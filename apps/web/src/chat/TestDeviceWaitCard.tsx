import { useEffect, useState } from 'react'
import { Hourglass, Smartphone } from '@/icons'
import { queuePlace, type TestDevicePlace, type TestPlatform } from '@ramu/shared/testDevices'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../workspace/TaskPane'
import { useWorkspaceActions } from '../workspace/workspace'
import { openScreen } from './screenTabs'

/** How often a waiting thread's place is read again; a queue moves when another thread lets a device go. */
const POLL_MS = 3000

/** A thread waiting in line for a test device: its place, Stop waiting, and the device's tab once it comes. */
export function TestDeviceWaitCard({ taskId, platform }: { taskId: string; platform: TestPlatform }) {
  useLanguage()
  const { invoke } = useHost()
  const { openView } = useWorkspaceActions()
  const [place, setPlace] = useState<TestDevicePlace | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () =>
      void invoke('testDevices.place', taskId).then(
        (next) => {
          if (!active) return
          setPlace(next)
          if (next.state === 'waiting') timer = setTimeout(read, POLL_MS)
        },
        () => {},
      )
    read()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [invoke, taskId])
  const what = t(platform === 'ios' ? 'iOS Simulator' : 'Android emulator')
  const waiting = place?.state === 'waiting'
  const detail =
    place?.state === 'waiting'
      ? (() => {
          const line = queuePlace(place.position)
          return t(line.text, line.values)
        })()
      : place?.state === 'held'
        ? place.name
        : t('No longer waiting')
  // Background status, so one quiet line like the tool rows around it; Stop waiting stays at its end.
  return (
    <div className="my-1 flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 px-1.5 text-control text-muted-foreground">
      {waiting ? (
        <Hourglass size={14} className="flex-none" aria-hidden="true" />
      ) : (
        <Smartphone size={14} className="flex-none" aria-hidden="true" />
      )}
      <span className="flex-none font-medium text-muted-foreground">{what}</span>
      <span className="min-w-0 flex-1 truncate text-caption" role="status">
        {place ? detail : t('Getting a device ready')}
      </span>
      {place?.state === 'held' && (
        <Button variant="ghost" size="xs" onClick={() => openScreen({ openView }, taskId, 'device')}>
          {t('Open test device')}
        </Button>
      )}
      {waiting && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() =>
            void invoke('testDevices.stop', taskId).then(
              () => setPlace({ state: 'none' }),
              (cause: unknown) => setError(errorText(cause)),
            )
          }
        >
          {t('Stop waiting')}
        </Button>
      )}
      {error && <span className="basis-full pl-[22px] text-caption text-bad">{error}</span>}
    </div>
  )
}
