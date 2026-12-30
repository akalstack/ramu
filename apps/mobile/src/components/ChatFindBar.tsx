import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { earlierWorkRow, workKey } from '@ramu/shared/chat/earlierWork'
import { FindWork } from '../runtime/useFindWork'
import { findInRows, matchKeys, nearestMatch, type FindMatch } from '../runtime/chatFind'
import { settledGroupRow } from '../runtime/toolGroupLine'
import type { TranscriptItem } from '../runtime/types'
import { space } from '../theme'
import { useSay } from '../i18n'
import { FindBar } from './FindBar'

/**
 * Find in a thread, as the desktop's thread header does: how many matches there are, and up and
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
  /** The last row on screen now. */
  lastSeen: () => string | undefined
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
  /** The row the search went out from, and the match being read. */
  const [at, setAt] = useState<{ row?: string; key?: string }>({})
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
  const keys = useMemo(() => matchKeys(matches), [matches])
  // More letters go on from where the person was reading, not from where an earlier letter brought the list; a step or
  // no words left starts afresh. The match being read stays the same one as output arrives and older turns are read.
  const pinned = at.key === undefined ? -1 : keys.indexOf(at.key)
  const row = rows.findIndex((each) => each.id === at.row)
  const shown = pinned >= 0 ? pinned : nearestMatch(matches, row < 0 ? rows.length : row)
  const target = matches[shown]
  const key = keys[shown]
  // The folds around a match open once, as the person comes to it: one they close then stays closed as rows arrive.
  const opened = useRef<string | null>(null)
  useEffect(() => {
    if (!target || key === undefined) return
    const showing = `${key}:${query}`
    onJump(opened.current === showing ? { ...target, folds: [] } : target, query.trim())
    opened.current = showing
    setAt((now) => (now.key === key ? now : { ...now, key }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- jumps when the match being read changes, not when the callback does or rows arrive above it
  }, [key, query])
  const look = (text: string) => {
    setQuery(text)
    setAt((now) => (text.trim() ? { row: now.row ?? lastSeen() } : {}))
  }
  const step = (delta: number) => {
    if (!matches.length) return
    const next = (shown + delta + matches.length) % matches.length
    setAt({ row: matches[next]!.id, key: keys[next] })
  }
  return (
    <View
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      style={{ position: 'absolute', left: space.m, right: space.m, top, zIndex: 5 }}
    >
      <FindBar
        label={say('Find in conversation')}
        query={query}
        onQuery={look}
        current={shown}
        count={matches.length}
        onStep={step}
        onSubmit={() => step(-1)}
        onClose={onClose}
      />
    </View>
  )
}
