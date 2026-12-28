import { useCallback, useEffect, useRef, useState } from 'react'
import { repeat } from '@ramu/shared/repeat'
import type { RamuMethods } from '@ramu/shared/api'
import { Button } from '@/components/desktop-button'
import { Check } from '@/icons'
import { ownHostId } from '../hosts'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { useRemembered } from './SettingsScope'

type Status = ReturnType<RamuMethods['computer.status']>

export const SETUP_STARTED =
  'Permission setup started on this Mac. Follow Open Computer Use’s prompts to allow Accessibility and Screen Recording, then return here.'

/**
 * What computer use still needs on a host, and the one action that goes on with it. Settings and Getting started share
 * it. The state is read again when the person returns from System Settings.
 */
export function useComputerSetup(hostId: string, readOnly = false) {
  const access = useRef({ hostId, readOnly })
  access.current = { hostId, readOnly }
  const canWrite = useCallback(() => access.current.hostId === hostId && !access.current.readOnly, [hostId])
  const [status, setStatus] = useRemembered<Status | null>(`computer.status:${hostId}`, null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [setupStarted, setSetupStarted] = useState(false)
  const refresh = useCallback(async () => {
    if (readOnly || access.current.readOnly || access.current.hostId !== hostId) return
    setStatus(await invokeOn(hostId, 'computer.status'))
  }, [hostId, readOnly, setStatus])
  useEffect(() => {
    let active = true
    void refresh().catch((reason) => active && setError(t(errorText(reason))))
    return () => {
      active = false
    }
  }, [refresh])
  useEffect(() => {
    if (!status?.apps?.available) return
    const check = () => {
      if (document.visibilityState !== 'hidden') void refresh().catch(() => {})
    }
    const stop = repeat(refresh, 3000)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      stop()
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [status?.apps?.available, refresh])
  // A host that does not update it by itself offers the update in App control instead.
  const oldUpdate = !!status?.appUpdate?.updateAvailable && status.appUpdate.automatic === undefined
  const install = async () => {
    if (!canWrite()) return
    setBusy(true)
    setError('')
    try {
      setSetupStarted(false)
      if (status?.apps?.available && status.appPermissions === null && !oldUpdate) {
        await refresh()
        return
      }
      if (status?.apps?.available && !oldUpdate) await invokeOn(hostId, 'computer.openSetup')
      else await invokeOn(hostId, 'computer.installApps')
      setSetupStarted(true)
      await refresh()
    } catch (reason) {
      setError(t(errorText(reason)))
      await refresh().catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  // A host that cannot run computer use at all (Linux, Windows) says so once instead of in every row and note.
  const unsupported = !!status && !status.runtime.available && status.runtime.reason === 'unsupported'
  return { status, error, busy, setupStarted, oldUpdate, unsupported, canWrite, refresh, install }
}

/** Installs, opens the permission prompts or updates, whichever is next. macOS asks on the host itself. */
export function ComputerSetupButton({
  hostId,
  setup: { status, busy, oldUpdate, install },
}: {
  hostId: string
  setup: ReturnType<typeof useComputerSetup>
}) {
  if (!status?.apps) return null
  return (
    <Button
      size="sm"
      disabled={busy || hostId !== ownHostId() || (!!status.appPermissions?.allGranted && !oldUpdate)}
      onClick={() => void install()}
    >
      {busy ? (
        t('Setting up…')
      ) : oldUpdate ? (
        t('Update')
      ) : status.appPermissions?.allGranted ? (
        <>
          <Check size={14} />
          {t('Permissions granted')}
        </>
      ) : status.apps.available && status.appPermissions === null ? (
        t('Retry permission check')
      ) : status.apps.available ? (
        t('Set up permissions')
      ) : (
        t('Install & set up')
      )}
    </Button>
  )
}
