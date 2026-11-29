import { useEffect, useState } from 'react'
import type { ActiveRecording } from '@ramu/shared/recording'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'

/** The thread's recording under way, as its host has it: never left over from before a restart or a lost connection. */
export function useRecording(taskId: string | undefined, visible: boolean): ActiveRecording | null {
  const { id: host, status, invoke } = useHost()
  const events = useHostRuntime()
  const [reading, setReading] = useState<{ taskId: string; host: string; recording: ActiveRecording } | null>(null)
  useEffect(() => {
    if (!taskId || !visible || status !== 'connected') return
    let active = true
    let latest = 0
    const read = () => {
      const mine = ++latest
      // A host without recording has none.
      void invoke('recordings.current', taskId)
        .catch(() => null)
        .then((recording) => {
          if (active && mine === latest) setReading(recording && { taskId, host, recording })
        })
    }
    read()
    const off = events.on('recording:changed', (changed) => {
      if (changed.taskId === taskId) read()
    })
    return () => {
      active = false
      off()
      setReading(null)
    }
  }, [taskId, visible, status, host, invoke, events])
  return reading && reading.taskId === taskId && reading.host === host ? reading.recording : null
}
