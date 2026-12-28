import { useState } from 'react'
import { MemoryStick } from '../icons'
import { useSay } from '../i18n'
import { megabytes, memoryReadings, memoryText, noteMemory } from '../runtime/appMemory'
import { copyText } from '../runtime/feedback'
import { useLatestStore } from '../runtime/store'
import { GroupRow } from './ListRow'

/** What the app holds in memory now and when it started, copied with the readings between them for a report. */
export function MemoryRow() {
  const say = useSay()
  const store = useLatestStore()
  const [now, setNow] = useState(() => noteMemory(store().threadsHeld()))
  if (!now) return null
  const first = memoryReadings()[0] ?? now
  const size = say('{0} MB now', { 0: megabytes(now.used) })
  return (
    <GroupRow
      icon={MemoryStick}
      title={say('App memory')}
      detail={first.at < now.at ? `${size} · ${say('{0} MB when it started', { 0: megabytes(first.used) })}` : size}
      accessibilityHint={say('Copies the readings since the app started')}
      onPress={() => {
        const next = noteMemory(store().threadsHeld()) ?? now
        setNow(next)
        void copyText(memoryText(next))
      }}
    />
  )
}
