import { useCallback, useEffect, useState } from 'react'
import { repeat } from '@ramu/shared/repeat'
import { testDeviceFix, type TestDeviceStatus } from '@ramu/shared/testDevices'
import { Button } from '@/components/desktop-button'
import { Check, Copy } from '@/icons'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { useRemembered } from './SettingsScope'

/** The terminal form of a fix Ramu can also run, so it can be pasted into a shell of the person's own. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="ghost"
      size="xs"
      title={command}
      onClick={() =>
        void navigator.clipboard.writeText(command).then(() => {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1500)
        })
      }
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      {copied ? t('Copied') : t('Copy command')}
    </Button>
  )
}

/** The button for one missing item: the page to get it from, or the command to copy. Ramu downloads nothing itself. */
export function FixButton({ item }: { item: string }) {
  const fix = testDeviceFix(item)
  if (!fix) return null
  if (fix.kind === 'command') return <CopyCommand command={fix.command} />
  return (
    <Button variant="ghost" size="xs" onClick={() => window.open(fix.url, '_blank', 'noopener')}>
      {t(fix.label)}
    </Button>
  )
}

/** A host's test devices and their setup, read again on focus. Settings and Getting started share it. */
export function useTestDevices(hostId: string) {
  const [status, setStatus] = useRemembered<TestDeviceStatus | null>(`testDevices.status:${hostId}`, null)
  const [error, setError] = useState<string | null>(null)
  const [settingUp, setSettingUp] = useState(false)
  const load = useCallback(
    () =>
      invokeOn(hostId, 'testDevices.status').then(
        (next) => {
          setStatus(next)
          setError(null)
        },
        (cause) => setError(errorText(cause)),
      ),
    [hostId, setStatus],
  )
  useEffect(() => {
    void load()
    const again = () => void load()
    window.addEventListener('focus', again)
    // Threads take and give back devices while the page is open.
    const stop = repeat(load, 10_000)
    return () => {
      window.removeEventListener('focus', again)
      stop()
    }
  }, [load])
  const call = (work: Promise<unknown>) => void work.then(load, (cause) => setError(t(errorText(cause))))
  /** `turnOn` also lets threads use them, for a setup that has no switch beside it. */
  const setUp = (turnOn = false) => {
    setSettingUp(true)
    setError(null)
    invokeOn(hostId, 'testDevices.setUp')
      .then(() => (turnOn ? invokeOn(hostId, 'testDevices.setEnabled', true) : undefined))
      .then(load, (cause) => setError(t(errorText(cause))))
      .finally(() => setSettingUp(false))
  }
  return { status, error, load, call, settingUp, setUp }
}
