import { useCallback, useEffect, useRef, useState } from 'react'
import type { SystemNotificationStatus } from '@ramu/shared/api'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'
import { ramu } from '../ipc'
import { errorText } from '../lib/errors'

/**
 * This computer's own notifications. Reading the state asks for nothing; only the button does. `status` stays null
 * while it is read and where there is no desktop shell to ask, so its row stays away.
 */
export function useSystemNotifications() {
  const [status, setStatus] = useState<SystemNotificationStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [tested, setTested] = useState(false)
  const [error, setError] = useState('')
  /** Sent to the system's settings: coming back tests again, the only way to learn what changed there. */
  const away = useRef(false)
  const test = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      setStatus(await ramu.invoke('app.notifications.test'))
      setTested(true)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }, [])
  const openSettings = () => {
    away.current = true
    setError('')
    void ramu.invoke('app.notifications.openSettings').catch((reason) => {
      away.current = false
      setError(errorText(reason))
    })
  }
  useEffect(() => {
    let live = true
    const read = () => {
      if (away.current) {
        away.current = false
        void test()
      } else
        void ramu.invoke('app.notifications.status').then(
          (next) => live && setStatus(next),
          () => {},
        )
    }
    read()
    window.addEventListener('focus', read)
    return () => {
      live = false
      window.removeEventListener('focus', read)
    }
  }, [test])
  return { status, busy, tested, error, test, openSettings }
}

type SystemNotifications = ReturnType<typeof useSystemNotifications>

/** One line, as copy to translate: what comes, or what to do about the state it is in. */
export function systemNotificationHelp(
  { status, busy, tested, error }: Pick<SystemNotifications, 'status' | 'busy' | 'tested' | 'error'>,
  /** What it says while there is nothing to do about the state. */
  usual = 'Questions, approvals and failures, while you are in another app.',
): string {
  if (error) return error
  if (busy && status?.state === 'unasked') return 'Choose Allow when your computer asks.'
  if (status?.state === 'blocked')
    return 'This computer is not letting Ramu notify you. Allow Ramu in its notification settings, then come back.'
  if (tested && status?.state === 'allowed')
    return 'Test sent. If you did not see it, check Focus and your notification settings.'
  return usual
}

/** Turn on, open the system's settings, or send a test: whichever fits the state. */
export function SystemNotificationButton({
  notifications: { status, busy, test, openSettings },
}: {
  notifications: SystemNotifications
}) {
  if (!status) return null
  const blocked = status.state === 'blocked' && status.settings
  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={() => (blocked ? openSettings() : void test())}>
      {busy
        ? t('Checking…')
        : blocked
          ? t('Open settings')
          : status.state === 'unasked'
            ? t('Turn on')
            : t('Send test')}
    </Button>
  )
}
