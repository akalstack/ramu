import { useEffect, useState } from 'react'
import type { ActiveRecording } from '@ramu/shared/recording'
import { useStore } from './store'

/** The thread's recording under way, as its host has it: never left over from before a restart or a lost connection. */
export function useRecording(host: string, task: string): ActiveRecording | null {
  const { invoke, isOnline, subscribe } = useStore()
  const online = isOnline(host)
  const scope = `${host}:${task}`
  const [reading, setReading] = useState<{ scope: string; recording: ActiveRecording } | null>(null)
  useEffect(() => {
    if (!task || !online) return
    let active = true
    let latest = 0
    const read = () => {
      const mine = ++latest
      // A host without recording has none.
      void invoke(host, 'recordings.current', task)
        .catch(() => null)
        .then((recording) => {
          if (active && mine === latest) setReading(recording && { scope, recording })
        })
    }
    read()
    const off = subscribe(host, (...[channel, payload]) => {
      if (channel === 'background:connection' || (channel === 'recording:changed' && payload.taskId === task)) read()
    })
    return () => {
      active = false
      off()
      setReading(null)
    }
  }, [host, task, scope, online, invoke, subscribe])
  return reading?.scope === scope ? reading.recording : null
}
