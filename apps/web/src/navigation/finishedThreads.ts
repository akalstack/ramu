import { useEffect, useRef, useState } from 'react'
import type { Task } from '@ramu/shared/types'
import { finishedUnopened, underWay } from '@ramu/shared/chat/threadFold'
import { deviceStorage } from '../deviceStorage'

const KEY = 'ramu.finished-unopened'

function load(): Set<string> {
  try {
    const saved: unknown = JSON.parse(deviceStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((key): key is string => typeof key === 'string') : [])
  } catch {
    return new Set()
  }
}

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((key) => b.has(key))

/**
 * The sidebar's threads that finished while it was on screen and have not been opened since, as `host:id` keys, kept on
 * this device across restarts. A host's unread marks leave out threads reporting to a chat, so the sidebar keeps its
 * own: a just-finished thread under a chat stays in view until the person opens it.
 */
export function useFinishedUnopened(threads: readonly { key: string; task: Task }[], opened: string | null) {
  const [keys, setKeys] = useState(load)
  const current = useRef(keys)
  const previous = useRef(new Map<string, boolean>())
  // What the rule reads of each thread, one line each, so the list is read again only when one of them changes.
  const lines = threads
    .map(({ key, task }) => `${key}\t${underWay(task) ? 1 : 0}\t${task.doneAt || task.status === 'archived' ? 1 : 0}`)
    .join('\n')
  useEffect(() => {
    const entries = lines
      ? lines.split('\n').map((line) => {
          const [key = '', going, done] = line.split('\t')
          return { key, going: going === '1', done: done === '1' }
        })
      : []
    const next = finishedUnopened(current.current, entries, previous.current, opened)
    if (same(current.current, next)) return
    current.current = next
    deviceStorage.setItem(KEY, JSON.stringify([...next]))
    setKeys(next)
  }, [lines, opened])
  return keys
}
