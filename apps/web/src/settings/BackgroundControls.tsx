import { useEffect, useState } from 'react'
import { type BackgroundStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ownHostId } from '../hosts'
import { notifyError } from '../chat/Notifications'
import { useRestartingHosts } from '../workspace/restartingHosts'
import { useAppSettings } from './AppSettings'
import { useSettingsEvents, useSettingsInvoke } from './SettingsScope'
import { useStagedValue } from './stagedChanges'
import { TerminalCommandButton, terminalCommandHelp, useTerminalCommand } from './TerminalCommand'

/** Whether the host keeps running in the background and starts at login, with the `ramu` terminal command. */
export function BackgroundControls({ compact = false, onInstalled }: { compact?: boolean; onInstalled?: () => void }) {
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  useLanguage()
  const app = useAppSettings()
  const [status, setStatus] = useState<BackgroundStatus | null>(null),
    [connected, setConnected] = useState(true),
    [busy, setBusy] = useState(false)
  const reload = () =>
    invoke('background.status').then(
      (s) => {
        setStatus(s)
        setConnected(true)
      },
      () => setConnected(false),
    )
  useEffect(() => {
    void reload()
    return on('background:connection', ({ connected, resumed }) => {
      setConnected(connected)
      if (connected && !resumed) void reload()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mount only] by design; the values it reads beyond these are current as of that run
  }, [])
  // Keep running and Start at login wait for Save changes like the rest of Settings; outside Settings they apply at once.
  const [keepRunning, stageKeepRunning] = useStagedValue(
    'background.keepRunning',
    status?.keepRunning ?? false,
    async (value: boolean) => {
      await invoke('background.keepRunning', value)
      await reload()
    },
  )
  const [startAtLogin, stageStartAtLogin] = useStagedValue(
    'background.login',
    status?.loginEnabled ?? false,
    async (value: boolean) => {
      const result = await invoke('background.login', value)
      if (result?.firstInstall) {
        onInstalled?.()
        await app.reload()
      }
      await reload()
    },
  )
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await reload()
    } catch (e) {
      notifyError(errorText(e), 'Background service')
    } finally {
      setBusy(false)
    }
  }
  // Only the desktop can install a login item, and only for its own host on macOS or Linux with systemd.
  const loginSupported = !!status?.loginSupported
  // Keep running is reported only for this computer's own service, the one this app can restart.
  const own = status?.keepRunning !== undefined
  const restarting = useRestartingHosts().has(ownHostId()) && own
  // Another host restarts under its own service manager; this waits until it answers again with a new process.
  const [restartingThere, setRestartingThere] = useState(false)
  const restartThere = async () => {
    const before = status?.pid
    setRestartingThere(true)
    try {
      await invoke('background.restart')
      for (let tries = 0; tries < 45; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 2000))
        const next = await invoke('background.status').catch(() => null)
        if (next && next.pid !== before) {
          setStatus(next)
          setConnected(true)
          return
        }
      }
      notifyError(t('The host has not answered since it restarted.'), t('Restart service'))
    } catch (e) {
      notifyError(errorText(e), t('Restart service'))
    } finally {
      setRestartingThere(false)
    }
  }
  // Running is the normal state and the status bar already shows when it is not; only a stopped service needs a prompt here.
  if (compact)
    return connected ? null : (
      <span className="inline-flex items-center gap-2 text-control text-muted-foreground" role="status">
        <span className={`size-1.5 rounded-full ${restarting ? 'animate-pulse bg-muted-foreground' : 'bg-(--warn)'}`} />
        {restarting ? t('Restarting…') : t('Background service stopped')}
        {!restarting && (
          <Button
            variant="secondary"
            size="sm"
            className="bg-fill hover:bg-fill-hover"
            disabled={busy}
            onClick={() => void act(() => invoke('background.start'))}
          >
            {t('Start')}
          </Button>
        )}
      </span>
    )
  return (
    <>
      <SettingsRow className="">
        <span>
          <strong>{t('Background service')}</strong>
          <span className="muted text-muted-foreground block block small text-caption">
            {status?.keepRunning === false
              ? t('Runs while Ramu is open, and stops when you close it.')
              : t('Threads and schedules keep running when Ramu closes. The host must stay awake.')}
          </span>
          <span className="muted text-muted-foreground block block small text-caption">
            {restarting
              ? t('Restarting…')
              : connected
                ? t('Running · PID {0}', { '0': status?.pid ?? '…' })
                : t('Stopped')}
          </span>
        </span>
        {/* Restart is the one action: stopping from here would leave nothing running to reconnect to. To keep it from
            running, turn off Keep running when Ramu closes, or use `ramu stop` in a terminal. */}
        {restarting || (connected && own) ? (
          <Button
            variant="secondary"
            className="bg-fill hover:bg-fill-hover"
            disabled={busy || restarting}
            onClick={() => void act(() => invoke('background.restartService', 'keep'))}
          >
            {t('Restart service')}
          </Button>
        ) : connected && status?.restartable ? (
          // Another host whose service manager starts it again, so restarting it from here never leaves it off.
          <Button
            variant="secondary"
            className="bg-fill hover:bg-fill-hover"
            disabled={busy || restartingThere}
            onClick={() => void restartThere()}
          >
            {restartingThere ? t('Restarting…') : t('Restart service')}
          </Button>
        ) : (
          !connected && (
            <Button
              variant="secondary"
              className="bg-fill hover:bg-fill-hover"
              disabled={busy}
              onClick={() => void act(() => invoke('background.start'))}
            >
              {t('Start')}
            </Button>
          )
        )}
      </SettingsRow>
      {status?.keepRunning !== undefined && (
        <SettingsRow className="settings-toggle">
          <span>
            <strong>{t('Keep running when Ramu closes')}</strong>
            <span className="muted text-muted-foreground small text-caption block block">
              {keepRunning
                ? t('Threads, schedules and your paired devices keep working after you close Ramu.')
                : t(
                    'Closing Ramu stops the service: running threads stop, schedules wait, and paired devices can’t connect until you open Ramu again.',
                  )}
            </span>
          </span>
          <Switch
            aria-label={t('Keep running when Ramu closes')}
            checked={keepRunning}
            disabled={busy}
            onCheckedChange={(checked) => {
              stageKeepRunning(checked)
              // Start at login needs the service to outlive the app, so turning that off takes it along.
              if (!checked && startAtLogin) stageStartAtLogin(false)
            }}
          />
        </SettingsRow>
      )}
      {loginSupported && (
        <SettingsRow className="settings-toggle">
          <span>
            <strong>{t('Start at login')}</strong>
            <span className="muted text-muted-foreground small text-caption block block">
              {!keepRunning
                ? t('Needs Keep running when Ramu closes.')
                : t(
                    'Start the background service when you sign in. The first time, Keep working while I’m away turns on too.',
                  )}
            </span>
          </span>
          <Switch
            aria-label={t('Start at login')}
            checked={startAtLogin}
            disabled={busy || !connected || !keepRunning}
            onCheckedChange={stageStartAtLogin}
          />
        </SettingsRow>
      )}
      <TerminalCommandRow />
    </>
  )
}
/** The `ramu` command for this computer's terminals, which runs the CLI inside this app. */
function TerminalCommandRow() {
  const command = useTerminalCommand((message) => message && notifyError(message, 'Terminal command'))
  if (!command.status) return null
  return (
    <SettingsRow className="">
      <span>
        <strong>{t('Terminal command')}</strong>
        <span className="muted text-muted-foreground block small text-caption">
          {terminalCommandHelp(command.status)}
        </span>
      </span>
      <TerminalCommandButton command={command} />
    </SettingsRow>
  )
}
