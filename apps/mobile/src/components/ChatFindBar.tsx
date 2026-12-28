import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { findInRows, type FindMatch } from '../runtime/chatFind'
import type { TranscriptItem } from '../runtime/types'
import { space } from '../theme'
import { useSay } from '../i18n'
import { FindBar } from './FindBar'

/**
 * Find in the loaded turns of a thread, as the desktop's thread header does: how many matches there are, and up and
 * down between them. It starts on the newest match, nearest where a chat is read, and Up goes back in time.
 */
export function ChatFindBar({
  rows,
  top,
  onJump,
  onClose,
  onHeight,
}: {
  /**
   * Where the bar sits in the transcript it searches, measured from the transcript's own top, which starts below the
   * thread's header: never from the screen's edge, which counted the header twice.
   */
  top: number
  rows: readonly (TranscriptItem | { kind: string; id: string })[]
  onJump: (match: FindMatch, query: string) => void
  onClose: () => void
  /** The bar grows with large text; a match is placed under its real height. */
  onHeight: (height: number) => void
}) {
  const say = useSay()
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const matches = useMemo(() => findInRows(rows, query), [rows, query])
  // A new query lands on its newest match; new output arriving keeps the one being read.
  useEffect(() => setCurrent(Math.max(0, matches.length - 1)), [query]) // eslint-disable-line react-hooks/exhaustive-deps -- a new query only
  const shown = Math.min(current, Math.max(0, matches.length - 1))
  const target = matches[shown]
  // The folds around a match open once, as the person comes to it: one they close then stays closed as rows arrive.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!target) return
    const reading = `${shown}:${query}`
    onJump(opened.current === reading ? { ...target, folds: [] } : target, query.trim())
    opened.current = reading
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jumps when the match being read changes, not when the callback does
  }, [target?.id, target?.index, shown, query])
  const step = (delta: number) => {
    if (matches.length) setCurrent((shown + delta + matches.length) % matches.length)
  }
  return (
    <View
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      style={{ position: 'absolute', left: space.m, right: space.m, top, zIndex: 5 }}
    >
      <FindBar
        label={say('Find in conversation')}
        query={query}
        onQuery={setQuery}
        current={shown}
        count={matches.length}
        onStep={step}
        onSubmit={() => step(-1)}
        onClose={onClose}
      />
    </View>
  )
}
