import { useCallback, useEffect, useState } from 'react'
import { Download, RefreshCw } from '@/icons'
import { Button } from '@/components/desktop-button'
import { SettingsRow } from '@/components/settings-row'
import { repeat } from '@ramu/shared/repeat'
import type { BackgroundStatus, Computer, HostUpdateResult } from '@ramu/shared/types'
import { hoursUntil, serviceBehindInstalledApp, type AppUpdateStatus } from '@ramu/shared/updates'
import { appUpdateView, remoteUpdateBlockText, updateErrorText } from '@ramu/shared/updateView'
import { Dialog as ConfirmDialog, timeAgo } from '../Menu'
import { invokeUncachedOn, ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { followRamu, updateConfirmText } from './HostUpdates'
import { RestartServiceDialog } from './RestartHostService'

/** What this device may do about another host's Ramu. */
export interface RemoteAccess {
  /** It may read the host's settings, never change or update it. */
  viewOnly: boolean
  /** It needs Change settings there before the host lets it update. */
  needsPermission: boolean
}

const reachable = (computer: Computer) => computer.status === 'connected' || computer.status === 'hostOutdated'

/**
 * Another host's Ramu, read from that host and kept current while the page is open. Nothing here ever asks this
 * computer: its version and updates are not the chosen host's.
 */
export function useRemoteUpdates(computer: Computer | undefined, viewOnly: boolean) {
  const [state, setState] = useState<AppUpdateStatus | null>(null)
  const [service, setService] = useState<BackgroundStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const id = computer && reachable(computer) ? computer.id : null
  const read = useCallback(async () => {
    if (!id) return
    await invokeUncachedOn(id, 'background.status').then(setService, () => {})
    // A view-only device is refused the update state; the service's version is what it may know.
    if (viewOnly) return
    await invokeUncachedOn(id, 'updates.status').then(
      (next) => {
        setState(next)
        setError(null)
      },
      (reason) => setError(errorText(reason)),
    )
  }, [id, viewOnly])
  useEffect(() => {
    void read()
    return repeat(read, 2000)
  }, [read])
  return { state, service, error, read }
}

/** Another host's version, its update, and installing it there, or why that has to be done on the host. */
export function RemoteUpdateRows({
  computer,
  access,
  updates: { state, service, error, read },
}: {
  computer: Computer
  access: RemoteAccess
  updates: ReturnType<typeof useRemoteUpdates>
}) {
  useLanguage()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [result, setResult] = useState<HostUpdateResult | null>(null)
  const [confirming, setConfirming] = useState<'update' | 'restart' | null>(null)
  const [installNow, setInstallNow] = useState(false)
  const name = computer.name
  const version = state?.currentVersion ?? service?.version ?? null
  if (!reachable(computer))
    return computer.status === 'connecting' ? (
      <Note>{t('Connecting…')}</Note>
    ) : (
      <Note>{t('{0} is offline. Connect it to see its version and update it.', { 0: name })}</Note>
    )
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    setFailure(null)
    setResult(null)
    try {
      await run()
    } catch (reason) {
      setFailure(errorText(reason))
    } finally {
      setBusy(false)
      await read()
    }
  }
  const check = () => act(() => invokeUncachedOn(computer.id, 'updates.check'))
  const apply = (now: boolean) =>
    act(async () => {
      const answer = await invokeUncachedOn(computer.id, 'updates.apply', now)
      setResult(answer)
      const end = await followRamu(computer.id, name, answer)
      if (!end) return
      setResult(end.installed ? { ...answer, message: end.message } : null)
      if (!end.installed) setFailure(end.message)
    })
  const blocked = remoteUpdateBlockText(
    state?.remoteUpdate,
    name,
    state?.release?.version ?? state?.waiting?.version ?? null,
  )
  // A host on an older Ramu says why only when asked to install; once it has refused, it is not offered again.
  const canInstall = !access.viewOnly && !access.needsPermission && !blocked && result?.outcome !== 'unavailable'
  const view = state ? appUpdateView(state) : null
  const offered = state?.release && state.phase !== 'downloading' && state.phase !== 'checking' ? state.release : null
  const working = busy || view?.tone === 'busy'
  const problem = failure ?? error ?? (state?.phase === 'error' ? state.error : null)
  const title = offered
    ? t('Ramu {0} is available', { 0: offered.version })
    : view
      ? t(view.title, view.values)
      : version
        ? t('Ramu {0}', { 0: version })
        : t('Checking…')
  const detail = problem
    ? t(updateErrorText(problem))
    : offered
      ? t('{0} has Ramu {1}.', { 0: name, 1: version ?? '' })
      : view
        ? t(view.detail, { ...view.values, 1: view.checkedAt ? timeAgo(view.checkedAt) : (view.values[1] ?? '') })
        : ''
  return (
    <>
      <SettingsRow className="" aria-live="polite">
        <span className="min-w-0">
          <strong className="block">{title}</strong>
          {detail && (
            <span className={`block text-caption ${problem ? 'text-bad' : 'text-muted-foreground'}`}>{detail}</span>
          )}
        </span>
        {!access.viewOnly && !access.needsPermission && (
          <span className="flex flex-none flex-wrap justify-end gap-1.5">
            <Button variant="secondary" disabled={working} onClick={() => void check()}>
              <RefreshCw size={14} />
              {t('Check for updates')}
            </Button>
            {offered && canInstall && (
              <Button
                disabled={working}
                onClick={() => {
                  setInstallNow(computer.status === 'hostOutdated')
                  setConfirming('update')
                }}
              >
                <Download size={14} />
                {busy ? t('Updating…') : t('Update Ramu')}
              </Button>
            )}
          </span>
        )}
      </SettingsRow>
      {access.viewOnly && (
        <Note>{t('This device may only view {0}. Update Ramu on that host, in Settings → About.', { 0: name })}</Note>
      )}
      {access.needsPermission && (
        <Note>{t('Updating Ramu on {0} from here needs Change settings there.', { 0: name })}</Note>
      )}
      {blocked && <Note url={state?.release?.notesUrl}>{t(blocked.text, blocked.values)}</Note>}
      {result && <Note url={result.notesUrl}>{result.message}</Note>}
      {state?.waiting && (
        <SettingsRow>
          <span className="min-w-0">
            <strong className="block">{t('{0} is waiting', { 0: `Ramu ${state.waiting.version}` })}</strong>
            <span className="block text-caption text-muted-foreground">
              {t('Out less than a day; offered in {0}h. A bad release is usually pulled by then.', {
                0: hoursUntil(state.waiting.settlesAt),
              })}
            </span>
          </span>
          {canInstall && (
            <Button
              variant="ghost"
              disabled={working}
              onClick={() => {
                setInstallNow(true)
                setConfirming('update')
              }}
            >
              {t('Update now')}
            </Button>
          )}
        </SettingsRow>
      )}
      {service?.version && (
        <SettingsRow className="">
          <span className="min-w-0">
            <strong className="block">{t('Service version')}</strong>
            <span className="block text-caption text-muted-foreground">
              {service.version} · {service.build ?? '—'}
            </span>
            {serviceBehindInstalledApp(service) && (
              <span className="block text-caption text-need" role="status">
                {t('Its service still runs Ramu {0}; Ramu {1} is installed.', {
                  0: service.version,
                  1: service.installedVersion ?? '',
                })}
              </span>
            )}
          </span>
          {serviceBehindInstalledApp(service) && !access.viewOnly && !access.needsPermission && (
            <Button variant="secondary" disabled={working} onClick={() => setConfirming('restart')}>
              {t('Restart service')}
            </Button>
          )}
        </SettingsRow>
      )}
      {confirming === 'update' && (
        <ConfirmDialog
          title={t('Update {0}?', { 0: name })}
          confirmLabel={t('Update Ramu')}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null)
            void apply(installNow)
          }}
        >
          <p className="m-0 text-caption text-muted-foreground">
            {updateConfirmText(computer, offered?.version ?? state?.waiting?.version ?? null)}
          </p>
        </ConfirmDialog>
      )}
      {confirming === 'restart' && (
        <RestartServiceDialog computer={computer} onClose={() => setConfirming(null)} onRestarted={() => void read()} />
      )}
    </>
  )
}

/** A line under the update row, with the release it is about when that helps. */
function Note({ children, url }: { children: string; url?: string }) {
  return (
    <SettingsRow className="">
      <span className="min-w-0 text-caption text-muted-foreground" role="status">
        {children}
      </span>
      {url && (
        <Button variant="ghost" size="sm" onClick={() => void ramu.invoke('app.openExternal', url).catch(() => {})}>
          {t('Release notes ↗')}
        </Button>
      )}
    </SettingsRow>
  )
}
