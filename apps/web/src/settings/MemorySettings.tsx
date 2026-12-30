import { DateTime } from 'luxon'
import { useContext, useEffect, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import type { MemoryPreferences, MemorySnapshot } from '@ramu/shared/types'
import { openToolSettings } from '../connectors/openToolSettings'
import { formatCount, t } from '../i18n'
import { onHostChanges } from '../workspace/hostChanges'
import { useHostId } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'
import { SettingsScopeContext, useSettingsInvoke } from './SettingsScope'

/** What the settings' host holds, read again when its notes change; null until it has answered. */
function useMemorySnapshot(): MemorySnapshot | null {
  const invoke = useSettingsInvoke()
  const shown = useHostId()
  const host = useContext(SettingsScopeContext)?.primaryId || shown
  const [snapshot, setSnapshot] = useState<MemorySnapshot | null>(null)
  useEffect(() => {
    let left = false
    const read = () =>
      void invoke('memory.get').then(
        (next) => !left && setSnapshot(next),
        () => {},
      )
    read()
    const stop = onHostChanges((channel, listener) => onHostEvent(host, channel, listener), ['memory:changed'], read)
    return () => {
      left = true
      stop()
    }
  }, [invoke, host])
  return snapshot
}

/** When cleanup last ran, beside its switch, and why it failed when it did. */
function LastCleanup({ snapshot }: { snapshot: MemorySnapshot }) {
  return (
    <span className="block text-caption text-muted-foreground">
      {snapshot.dreaming
        ? t('Cleaning up memory…')
        : snapshot.dreamedAt
          ? t('Last cleanup {0}', { 0: DateTime.fromMillis(snapshot.dreamedAt).toRelative() ?? '' })
          : t('Not cleaned up yet')}
      {snapshot.error && (
        <span role="alert" className="block text-bad line-clamp-3 [overflow-wrap:anywhere]" title={snapshot.error}>
          {snapshot.error}
        </span>
      )}
    </span>
  )
}

/** Whether agents share memory and clean it up. The notes themselves are listed in Customize → Memory. */
export function MemorySettings({
  value,
  onChange,
}: {
  value: MemoryPreferences
  onChange: (value: MemoryPreferences) => void
}) {
  const shown = useHostId()
  const host = useContext(SettingsScopeContext)?.primaryId || shown
  const snapshot = useMemorySnapshot()
  const saved = snapshot?.memories.filter((memory) => memory.status === 'active').length
  return (
    <div className="settings-form [&_p]:m-[0_0_8px] [&_>_p.muted]:m-[12px_0] [&_>_p.muted]:leading-[1.55] flex flex-col gap-0">
      <SettingsGroupTitle>{t('Memory')}</SettingsGroupTitle>
      <SettingsRow setting="memory.enabled">
        <SettingsLabel
          title={t('Shared memory')}
          help={t('Agents on every provider read and save the same notes, including during threads.')}
        />
        <Switch
          aria-label={t('Shared memory')}
          checked={value.enabled}
          onCheckedChange={(enabled) => onChange({ ...value, enabled })}
        />
      </SettingsRow>
      {value.enabled && (
        <SettingsRow setting="memory.dream">
          <span>
            <SettingsLabel
              title={t('Memory cleanup')}
              help={t(
                'Once a day, merge duplicates and archive unused notes. Notes you wrote are never changed. Uses model tokens. Anything archived can be restored.',
              )}
            />
            {snapshot && <LastCleanup snapshot={snapshot} />}
          </span>
          <Switch
            aria-label={t('Memory cleanup')}
            checked={value.dream}
            onCheckedChange={(dream) => onChange({ ...value, dream })}
          />
        </SettingsRow>
      )}
      <SettingsRow>
        <SettingsLabel title={t('Saved memories')} help={t('Search, edit, archive and import them in Customize.')} />
        <span className="flex flex-none items-center gap-3">
          {saved !== undefined && (
            <span className="text-control text-muted-foreground tabular-nums">{formatCount(saved)}</span>
          )}
          <Button
            variant="secondary"
            size="sm"
            aria-label={t('Open saved memories')}
            onClick={() => openToolSettings('memory', undefined, host)}
          >
            {t('Open')}
          </Button>
        </span>
      </SettingsRow>
    </div>
  )
}
