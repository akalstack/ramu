import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AUTONOMY_POLICY,
  cleanOverrides,
  overrideChoices,
  type AutonomyGroupId,
  type AutonomyOverrides,
  type AutonomyTier,
} from '@ramu/shared/autonomy'
import type { AutonomyActivityEntry } from '@ramu/shared/autonomyActivity'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { Dropdown } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime, useWorkspace } from '../workspace/workspace'
import type { DraftProps } from './ToggleRow'
import { onHostChanges } from '../workspace/hostChanges'

const TIER_LABEL: Record<AutonomyTier, string> = {
  automatic: 'By itself',
  undo: 'By itself, with Undo',
  ask: 'Ask me',
}

/** Recent actions shown under the table; the rest stay on the host. */
const SHOWN = 8

/**
 * What agents do by themselves, with Undo, or only after asking: the shared policy table, a project's own choices
 * (ask more, or drop Undo; what always asks stays that way) and what agents did lately, with Undo.
 */
export function AutonomySettings({ draft, onChange, busy }: DraftProps) {
  const ws = useWorkspace()
  const projects = ws.projects
  const [projectId, setProjectId] = useState('')
  const overrides: AutonomyOverrides = projectId ? cleanOverrides(draft.autonomy?.[projectId]) : {}
  const choose = (id: AutonomyGroupId, tier: AutonomyTier) => {
    const next = cleanOverrides({ ...overrides, [id]: tier })
    const all = { ...draft.autonomy }
    if (Object.keys(next).length) all[projectId] = next
    else delete all[projectId]
    onChange({ ...draft, autonomy: all })
  }
  return (
    <>
      <SettingsGroupTitle>{t('What agents do by themselves')}</SettingsGroupTitle>
      <SettingsRow setting="autonomy">
        <SettingsLabel
          title={t('Autonomy')}
          help={t(
            'Agents do the thread’s own work by themselves, show an Undo for lasting changes, and always ask before reaching other people, spending money, publishing or deleting what cannot come back. A repository can ask more.',
          )}
        />
        <Dropdown
          label={t('Repository')}
          value={projectId}
          options={[
            { value: '', label: t('Every repository') },
            ...projects.map((project) => ({ value: project.id, label: project.name })),
          ]}
          onChange={setProjectId}
        />
      </SettingsRow>
      {AUTONOMY_POLICY.map((group) => {
        const tier = overrides[group.id] ?? group.tier
        const choices = overrideChoices(group.id)
        return (
          <SettingsRow key={group.id}>
            <SettingsLabel title={t(group.label)} help={t(group.detail)} />
            {projectId && choices.length > 1 ? (
              <Dropdown
                label={t(group.label)}
                value={tier}
                disabled={busy}
                options={choices.map((choice) => ({
                  value: choice,
                  label:
                    choice === group.tier ? t('{0} (default)', { 0: t(TIER_LABEL[choice]) }) : t(TIER_LABEL[choice]),
                }))}
                onChange={(value) => choose(group.id, value as AutonomyTier)}
              />
            ) : (
              <span className="text-caption text-muted-foreground">{t(TIER_LABEL[tier])}</span>
            )}
          </SettingsRow>
        )
      })}
      <AutonomyActivityList />
    </>
  )
}

function AutonomyActivityList() {
  const { invoke } = useHost()
  const { on } = useHostRuntime()
  const ws = useWorkspace()
  const [entries, setEntries] = useState<AutonomyActivityEntry[] | null>(null)
  const [undoing, setUndoing] = useState<string | null>(null)
  const latest = useRef(0)
  const load = useCallback(() => {
    const request = ++latest.current
    void invoke('autonomy.activity').then(
      (next) => request === latest.current && setEntries(next),
      () => {},
    )
  }, [invoke])
  useEffect(() => {
    load()
    return onHostChanges(on, ['autonomy:changed'], load)
  }, [load, on])
  if (!entries?.length) return null
  const undo = (id: string) => {
    setUndoing(id)
    void invoke('autonomy.undo', id)
      .then(load)
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setUndoing(null))
  }
  return (
    <>
      <SettingsGroupTitle>{t('Done by agents lately')}</SettingsGroupTitle>
      {entries.slice(0, SHOWN).map((entry) => {
        const group = AUTONOMY_POLICY.find((item) => item.id === entry.group)
        const thread = ws.task(entry.taskId)?.title
        return (
          <SettingsRow key={entry.id}>
            <SettingsLabel
              title={
                entry.summary ? `${t(group?.label ?? entry.tool)}: ${entry.summary}` : t(group?.label ?? entry.tool)
              }
              help={[new Date(entry.at).toLocaleString(), thread].filter(Boolean).join(' · ')}
            />
            {entry.undoneAt ? (
              <span className="text-caption text-muted-foreground">{t('Undone')}</span>
            ) : entry.undoable ? (
              <Button variant="secondary" size="xs" disabled={undoing === entry.id} onClick={() => undo(entry.id)}>
                {t('Undo')}
              </Button>
            ) : null}
          </SettingsRow>
        )
      })}
    </>
  )
}
