import { useEffect, useMemo, useRef, useState } from 'react'
import { TextInput, View } from 'react-native'
import { ChevronDown, ChevronUp, Search, X } from '../icons'
import { findInRows, type FindMatch } from '../runtime/chatFind'
import type { TranscriptItem } from '../runtime/types'
import { TEXT_SCALE, font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { Glass } from './Glass'
import { IconButton, T } from './ui'

/** The bar's height, so a match the list scrolls to lands just under it. */
export const FIND_BAR_HEIGHT = 44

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
  const { c, textSize } = useTheme()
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
      <Glass
        radius={radius.full}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: FIND_BAR_HEIGHT,
          paddingLeft: space.m,
          gap: 2,
        }}
      >
        <Search size={15} color={c.text2} />
        <TextInput
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder={say('Find in conversation')}
          accessibilityLabel={say('Find in conversation')}
          placeholderTextColor={c.text3}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => step(-1)}
          // The whole height of the bar with no padding of the platform's own, so the words and the cursor sit on the
          // icons' centre line; Android also adds room around its font and would sit them off it.
          style={{
            flex: 1,
            minWidth: 0,
            alignSelf: 'stretch',
            padding: 0,
            marginLeft: space.s,
            marginRight: space.xs,
            color: c.text,
            fontSize: font.control * TEXT_SCALE[textSize],
            textAlignVertical: 'center',
            includeFontPadding: false,
          }}
        />
        {query.trim() ? (
          <T
            size={font.caption}
            tone="text2"
            style={{ fontVariant: ['tabular-nums'] }}
            accessibilityLiveRegion="polite"
          >
            {matches.length ? say('{0} of {1}', { 0: shown + 1, 1: matches.length }) : say('No matches')}
          </T>
        ) : null}
        <IconButton
          icon={ChevronUp}
          label={say('Previous match')}
          tone="text2"
          disabled={matches.length < 2}
          onPress={() => step(-1)}
        />
        <IconButton
          icon={ChevronDown}
          label={say('Next match')}
          tone="text2"
          disabled={matches.length < 2}
          onPress={() => step(1)}
        />
        <IconButton icon={X} label={say('Close find')} tone="text2" onPress={onClose} />
      </Glass>
    </View>
  )
}
