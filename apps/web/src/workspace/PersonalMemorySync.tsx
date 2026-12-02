import { useEffect, useRef, useState } from 'react'
import { personalMemoryPlan, type HostMemories } from '@ramu/shared/personalMemory'
import { invokeOn } from '../ipc'
import { useComputers } from './computers'
import { onHostEvent } from './workspace'

/**
 * Keeps personal notes ("About you") the same on every connected host: when a host's memory changes, or a host
 * connects, each host is sent the personal notes it lacks or holds an older version of. The newest `updatedAt` wins.
 * Every other note stays on the host that saved it.
 */
export function PersonalMemorySync() {
  const computers = useComputers()
  const running = useRef(false)
  const again = useRef(false)
  const [tick, setTick] = useState(0)
  const connected = (computers?.computers ?? []).filter((computer) => computer.status === 'connected')
  const connectedKey = connected.map((computer) => computer.id).join(',')
  useEffect(() => {
    const stops = connected.map((computer) =>
      onHostEvent(computer.id, 'memory:changed', () => setTick((value) => value + 1)),
    )
    return () => stops.forEach((stop) => stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows which hosts are connected
  }, [connectedKey])
  useEffect(() => {
    if (connected.length < 2) return
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    const names = new Map(connected.map((computer) => [computer.id, computer.name]))
    const run = async () => {
      const hosts = (
        await Promise.all(
          connected.map((computer) =>
            invokeOn(computer.id, 'memory.get').then(
              (snapshot): HostMemories => ({ hostId: computer.id, memories: snapshot.memories }),
              () => null,
            ),
          ),
        )
      ).filter((entry): entry is HostMemories => !!entry)
      // A host that refuses (view-only, memory turned off, an older Ramu) keeps what it has; the others still converge.
      for (const delivery of personalMemoryPlan(hosts))
        await invokeOn(delivery.to, 'memory.adopt', delivery.notes, names.get(delivery.from) ?? delivery.from).catch(
          () => {},
        )
    }
    void run()
      .catch(() => {})
      .finally(() => {
        running.current = false
        if (again.current) {
          again.current = false
          setTick((value) => value + 1)
        }
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when hosts connect or a host's memory changes
  }, [connectedKey, tick])
  return null
}
