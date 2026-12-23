import { useState } from 'react'
import type { ToolUpdate } from '@ramu/shared/api'
import { appUpdateHelp, nextAppRelease } from '@ramu/shared/computerStatus'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { ownHostId } from '../hosts'
import { t } from '../i18n'
import { errorText } from '../lib/errors'

/** A tool Ramu installed on a host: what runs, what is next, and whether it moves there by itself. */
export function ToolUpdateRow({
  hostId,
  title,
  tool,
  update,
  automatic,
  disabled = false,
  onAutomatic,
  onUpdate,
  onRollBack,
  refresh,
}: {
  hostId: string
  /** The switch's name, translated. */
  title: string
  tool: Parameters<typeof appUpdateHelp>[1]
  update: ToolUpdate
  automatic: boolean
  disabled?: boolean
  onAutomatic: (on: boolean) => void
  onUpdate: () => Promise<unknown>
  onRollBack: () => Promise<unknown>
  refresh: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (reason) {
      setError(t(errorText(reason)))
    } finally {
      await refresh().catch(() => {})
      setBusy(false)
    }
  }
  const help = appUpdateHelp(update, tool)
  const next = nextAppRelease(update)
  const working = busy || update.phase === 'installing'
  return (
    <>
      <SettingsRow>
        <SettingsLabel
          title={title}
          help={t(help.text, Object.fromEntries(help.values.map((value, at) => [at, t(value)])))}
        />
        <span className="flex flex-none items-center gap-2.5">
          {next ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled || working || (!!update.approval && hostId !== ownHostId())}
              onClick={() => void act(onUpdate)}
            >
              {working ? t('Updating…') : t('Update to {0}', { 0: next })}
            </Button>
          ) : (
            update.previousVersion && (
              <Button size="sm" variant="secondary" disabled={disabled || working} onClick={() => void act(onRollBack)}>
                {t('Go back to {0}', { 0: update.previousVersion })}
              </Button>
            )
          )}
          <Switch aria-label={title} checked={automatic} disabled={disabled} onCheckedChange={onAutomatic} />
        </span>
      </SettingsRow>
      {error && (
        <p role="alert" className="m-0 mb-3 text-caption text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
