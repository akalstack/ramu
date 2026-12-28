import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { earlierWorkRow, workKey } from '@ramu/shared/chat/earlierWork'
import { FindWork } from '../runtime/useFindWork'
import { findInRows, nearestMatch, type FindMatch } from '../runtime/chatFind'
import { settledGroupRow } from '../runtime/toolGroupLine'
import type { TranscriptItem } from '../runtime/types'
import { space } from '../theme'
import { useSay } from '../i18n'
import { FindBar } from './FindBar'

/**
 * Find in the loaded turns of a thread, as the desktop's thread header does: how many matches there are, and up and
 * down between them. It starts on the match nearest what is on screen, and Up goes back in time.
 */
export function ChatFindBar({
  rows,
  lastSeen,
  top,
  onSearch,
  onJump,
  onClose,
  onHeight,
}: {
  /**
   * Where the bar sits in the transcript it searches, measured from the transcript's own top, which starts below the
   * thread's header: never from the screen's edge, which counted the header twice.
   */
  top: number
  /** The last row on screen now, by its place in `rows`. */
  lastSeen: () => number
  rows: readonly (TranscriptItem | { kind: string; id: string })[]
  /** Whether there are words to look for; until then an open bar reads nothing. */
  onSearch: (searching: boolean) => void
  onJump: (match: FindMatch, query: string) => void
  onClose: () => void
  /** The bar grows with large text; a match is placed under its real height. */
  onHeight: (height: number) => void
}) {
  const say = useSay()
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const work = useContext(FindWork)
  const matches = useMemo(
    () =>
      findInRows(rows, query, (tools) => settledGroupRow(tools, say).title, {
        steps: (marker) => work.get(workKey(marker)),
        line: (marker) => earlierWorkRow(marker, say).title,
      }),
    [rows, query, say, work],
  )
  const searching = !!query.trim()
  useEffect(() => {
    onSearch(searching)
    return () => onSearch(false)
  }, [onSearch, searching])
  // Closing the bar lets go of what was read for it.
  useEffect(() => () => void findInRows([], ''), [])
  // More letters go on from where the person was reading, not from where an earlier letter brought the list; a step or
  // no words left starts afresh. New output arriving keeps the match being read.
  const reading = useRef<number | null>(null)
  useEffect(() => {
    if (!query.trim()) reading.current = null
    else reading.current ??= lastSeen()
    setCurrent(nearestMatch(matches, reading.current ?? 0))
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps -- a new query only
  const shown = Math.min(current, Math.max(0, matches.length - 1))
  const target = matches[shown]
  // The folds around a match open once, as the person comes to it: one they close then stays closed as rows arrive.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!target) return
    const showing = `${shown}:${query}`
    onJump(opened.current === showing ? { ...target, folds: [] } : target, query.trim())
    opened.current = showing
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jumps when the match being read changes, not when the callback does
  }, [target?.id, target?.index, shown, query])
  const step = (delta: number) => {
    if (!matches.length) return
    const next = (shown + delta + matches.length) % matches.length
    reading.current = matches[next]!.index
    setCurrent(next)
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
