import { Dialog as ConfirmDialog } from '../Menu'
import { VIEW_ONLY_WRITE_NOTICE } from '../composer/viewerAccess'
import { useStagedValue } from './stagedChanges'
import { useCallback, useContext, useEffect, useState } from 'react'
import { SettingsScopeContext, useRemembered } from './SettingsScope'
import { SETTINGS_FORM_CLASS } from './constants'
import { ownHostId } from '../hosts'
import { repeat } from '@ramu/shared/repeat'
import type { RamuMethods } from '@ramu/shared/api'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/desktop-button'
import { invokeOn } from '../ipc'
import { t, useLanguage } from '../i18n'
import { appControlHelp, runtimeHelp } from '@ramu/shared/computerStatus'
import { errorText } from '../lib/errors'
import { ToolUpdateRow } from './ToolUpdateRow'
import { ComputerSetupButton, SETUP_STARTED, useComputerSetup } from './computerSetup'

type Status = ReturnType<RamuMethods['computer.status']>

/**
 * The macOS setup computer use needs and how it behaves on the host. Whether a thread may use it is its access mode's
 * call: Full access opens it at once, other modes ask on a card.
 */
export function ComputerSettings({ hostId, readOnly = false }: { hostId: string; readOnly?: boolean }) {
  useLanguage()
  const setup = useComputerSetup(hostId, readOnly)
  const { status, error, busy, setupStarted, unsupported, canWrite, refresh } = setup
  const [realPointer, stageRealPointer] = useStagedValue(
    'computer.globalPointer',
    !!status?.globalPointer,
    async (checked) => {
      if (!canWrite()) return
      await invokeOn(hostId, 'computer.setGlobalPointer', checked)
      await refresh()
    },
  )
  if (readOnly)
    return (
      <p role="status" className="text-caption text-muted-foreground">
        {t(VIEW_ONLY_WRITE_NOTICE)}
      </p>
    )
  return (
    <>
      <SettingsGroupTitle>{t('Computer use')}</SettingsGroupTitle>
      <p role="status" className="m-[0_0_12px] text-caption text-muted-foreground">
        {t(runtimeHelp(status))}
      </p>
      {status?.apps && !unsupported && (
        <SettingsRow>
          <SettingsLabel title={t('App control')} help={t(appControlHelp(status))} />
          {!(!status.apps.available && status.apps.reason === 'unsupported') && (
            <ComputerSetupButton hostId={hostId} setup={setup} />
          )}
        </SettingsRow>
      )}
      {setupStarted && !status?.appPermissions?.allGranted && (
        <p role="status" className="text-caption text-muted-foreground">
          {t(SETUP_STARTED)}
        </p>
      )}
      {status?.appUpdate?.automatic !== undefined && (
        <AppUpdateRow hostId={hostId} update={status.appUpdate} canWrite={canWrite} refresh={refresh} />
      )}
      {status?.apps?.available && (
        <SettingsRow>
          <SettingsLabel
            title={t('Let app drags use your real pointer')}
            help={t(
              status.globalPointer
                ? 'On. Dragging in an app can move windows and select text, and it may move your pointer while the agent works.'
                : 'Off. Drags stay inside the app and never move your pointer, but cannot move windows or select text.',
            )}
          />
          <Switch
            aria-label={t('Let app drags use your real pointer')}
            checked={realPointer}
            disabled={busy}
            onCheckedChange={stageRealPointer}
          />
        </SettingsRow>
      )}
      <LockedUseRow hostId={hostId} canWrite={canWrite} visible={!!status?.apps?.available} />
      {!unsupported && (
        <p className="m-[0_0_12px] text-caption text-muted-foreground">
          {t(
            'macOS asks for Screen Recording and Accessibility the first time. Where supported, display control pauses when you use the mouse or keyboard. Choose Take over to step in.',
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="m-[0_0_12px] text-caption text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

/** Ramu's own copy of Open Computer Use. Its switch is saved with the page's other changes. */
function AppUpdateRow({
  hostId,
  update,
  canWrite,
  refresh,
}: {
  hostId: string
  update: NonNullable<Status['appUpdate']>
  canWrite: () => boolean
  refresh: () => Promise<void>
}) {
  const [automatic, stageAutomatic] = useStagedValue('computer.appAutoUpdate', !!update.automatic, async (checked) => {
    if (!canWrite()) return
    await invokeOn(hostId, 'computer.setAppAutoUpdate', checked)
    await refresh()
  })
  const call = async (method: 'computer.installApps' | 'computer.rollBackApps') => {
    if (canWrite()) await invokeOn(hostId, method)
  }
  return (
    <ToolUpdateRow
      hostId={hostId}
      title={t('Auto-update Open Computer Use')}
      tool="computer"
      update={update}
      automatic={automatic}
      onAutomatic={stageAutomatic}
      onUpdate={() => call('computer.installApps')}
      onRollBack={() => call('computer.rollBackApps')}
      refresh={refresh}
    />
  )
}

type LockedUse = ReturnType<RamuMethods['computer.lockedUse']>

/**
 * Working through a locked screen. It installs signed components into macOS sign-in and needs an administrator password
 * at the Mac, so it is a two-step choice that explains that first, and it can be turned off again here.
 */
function LockedUseRow({ hostId, visible, canWrite }: { hostId: string; visible: boolean; canWrite: () => boolean }) {
  useLanguage()
  const [state, setState] = useRemembered<LockedUse | null>(`computer.lockedUse:${hostId}`, null)
  const [confirming, setConfirming] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const read = useCallback(async () => {
    if (!canWrite()) return
    try {
      const next = await invokeOn(hostId, 'computer.lockedUse')
      setState(next)
      // Keep following while the installer is open, even after leaving and coming back; stop once it has ended.
      setWaiting(!next.enabled && !!next.installer?.running)
    } catch (reason) {
      setError(t(errorText(reason)))
    }
  }, [canWrite, hostId, setState])
  useEffect(() => {
    if (visible) void read()
  }, [visible, read])
  // The installer waits for the person at the Mac, so look again until it finishes or they stop waiting.
  useEffect(() => {
    if (!waiting) return
    const stopReading = repeat(read, 3000)
    const stop = setTimeout(() => setWaiting(false), 10 * 60_000)
    return () => {
      stopReading()
      clearTimeout(stop)
    }
  }, [waiting, read])
  if (!visible) return null
  if (!state)
    return error ? (
      <p role="alert" className="m-[0_0_12px] text-caption text-destructive">
        {error}
      </p>
    ) : null
  // It installs into that Mac's sign-in and asks for its administrator password, so only that Mac can change it.
  const here = hostId === ownHostId()
  const act = async (work: () => Promise<LockedUse>, after?: () => void) => {
    if (!canWrite()) return
    setError('')
    try {
      setState(await work())
      after?.()
    } catch (reason) {
      setError(t(errorText(reason)))
    }
  }
  const installer = state.installer
  // The installer ended without turning it on: what it said, or what macOS still needs.
  const stopped = !state.enabled && installer && !installer.running
  const help = state.enabled
    ? state.available
      ? state.components && state.components.installed !== state.components.current
        ? t(
            'On, with lock screen components from version {0}. To update them to {1}, unlock this Mac and turn this off and on again. macOS asks for the administrator password, and may ask for the permissions again.',
            { 0: state.components.installed, 1: state.components.current },
          )
        : t('On. The agent can keep working while this Mac is locked.')
      : t('On, but not ready: {0}', { 0: state.blockers[0] ?? state.stage })
    : installer?.running || waiting
      ? t('Enter the administrator password in the prompt on this Mac. It can open behind other windows.')
      : stopped && installer.error
        ? t('Setup stopped: {0}', { 0: installer.error })
        : stopped
          ? t('Almost done: {0}', { 0: state.blockers[0] ?? state.stage })
          : t('Off. The agent stops at the lock screen.')
  const where = here ? '' : ` ${t('Change it in Ramu on that Mac. It asks for that Mac’s administrator password.')}`
  return (
    <>
      <SettingsRow>
        <SettingsLabel title={t('Keep working while the screen is locked')} help={help + where} />
        <Switch
          aria-label={t('Keep working while the screen is locked')}
          checked={state.enabled}
          disabled={waiting || !!installer?.running || !here}
          onCheckedChange={(checked) =>
            checked ? setConfirming(true) : void act(() => invokeOn(hostId, 'computer.lockedUseDisable'))
          }
        />
      </SettingsRow>
      {confirming && !state.enabled && (
        <ConfirmDialog
          title={t('Keep working while the screen is locked?')}
          confirmLabel={t('Continue on this Mac')}
          onCancel={() => setConfirming(false)}
          onConfirm={() =>
            void act(
              () => invokeOn(hostId, 'computer.lockedUseEnable'),
              () => {
                setConfirming(false)
                setWaiting(true)
              },
            )
          }
        >
          <p>
            {t(
              'This installs signed Open Computer Use components into macOS sign-in. macOS will ask for your administrator password and for Accessibility, Screen Recording and Input Monitoring. Only Ramu’s approved client can use it, and you can turn it off here anytime. Anyone who controls Ramu on this Mac can then act while it is locked.',
            )}
          </p>
        </ConfirmDialog>
      )}
      {stopped && !installer.error && here && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() =>
            void invokeOn(hostId, 'computer.openSetup').then(read, (reason) => setError(t(errorText(reason))))
          }
        >
          {t('Open permission setup')}
        </Button>
      )}
      {error && (
        <p role="alert" className="m-0 text-caption text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

/** Settings → Computer: the selected host's computer access, kept apart from the browser settings. */
export function ComputerUseSettings() {
  useLanguage()
  const scope = useContext(SettingsScopeContext)
  const hostId = scope?.primaryId ?? ownHostId()
  return (
    <div className={SETTINGS_FORM_CLASS}>
      <ComputerSettings
        key={`computer:${hostId}`}
        hostId={hostId}
        readOnly={!!scope?.targets.find((target) => target.id === hostId)?.viewOnly}
      />
    </div>
  )
}
