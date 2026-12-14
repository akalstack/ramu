import {
  startedChip,
  startedCounts,
  startedSplit,
  startedThreads,
  type StartedCountPart,
  type StartedCounts,
} from '@ramu/shared/chat/startedThreads'
import { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { useSay } from '../i18n'
import { useStore, useStoreFields } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, ROW_FONT_LIMIT } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { T } from './ui'

const TONE: Record<StartedCountPart['kind'], 'need' | 'text' | 'text2'> = {
  'needs-you': 'need',
  working: 'text',
  waiting: 'text2',
}

/** The threads `chat` started on its host, still open, read from the live list the phone keeps. */
export function useStartedThreads(chat: Chat | undefined) {
  const store = useStore()
  const computerId = chat?.computerId
  const taskId = chat?.taskId
  return useMemo(
    () =>
      computerId !== undefined && taskId !== undefined
        ? startedThreads(
            taskId,
            store.chats.filter((other) => other.computerId === computerId),
            (other) => (other.goal ? { ...other.goal, verifying: !!other.goal.claim } : other.goalState),
          )
        : { open: [], done: [] },
    [store.chats, computerId, taskId],
  )
}

const NONE: StartedCounts = { working: 0, waiting: 0, needsYou: 0 }

/**
 * How many of them work, wait and need the person, redrawn only when a count changes. Off (all zero, nothing read) for
 * a thread that is not a chat, so a list of rows does not group every thread on each change.
 */
export function useStartedCounts(chat: Chat | undefined, enabled = true): StartedCounts {
  return useStoreFields((store) =>
    chat && enabled
      ? startedCounts(
          startedThreads(
            chat.taskId,
            store.chats.filter((other) => other.computerId === chat.computerId),
            (other) => (other.goal ? { ...other.goal, verifying: !!other.goal.claim } : other.goalState),
          ).open,
        )
      : NONE,
  )
}

/** The full split, "2 working · 6 waiting · 1 needs you", with needs you in its colour. Nothing when none is open. */
export function StartedSplit({ counts, size = font.caption }: { counts: StartedCounts; size?: number }) {
  const say = useSay()
  const parts = startedSplit(counts)
  if (!parts.length) return null
  return (
    <T size={size} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }} maxFontSizeMultiplier={ROW_FONT_LIMIT}>
      {parts.map((part, index) => (
        <T key={part.kind} size={size} tone={TONE[part.kind]} weight={part.kind === 'needs-you' ? '600' : undefined}>
          {`${index ? ' · ' : ''}${say(part.text, part.values)}`}
        </T>
      ))}
    </T>
  )
}

/**
 * The one chip a narrow header shows: the most urgent count (needs you, then working, then waiting) and how many the
 * rest hold, "2 working +6". It keeps its own width and never takes the title's; tapping it opens the threads.
 */
export function StartedChip({ counts, onPress }: { counts: StartedCounts; onPress?: () => void }) {
  const say = useSay()
  const chip = startedChip(counts)
  if (!chip) return null
  const { part, more } = chip
  const label = `${say(part.text, part.values)}${more ? ` +${more}` : ''}`
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={startedSplit(counts)
        .map((entry) => say(entry.text, entry.values))
        .join(' · ')}
      onPress={onPress}
      hitSlop={6}
      style={{ flexShrink: 0 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {part.kind === 'waiting' ? null : (
          <StatusGlyph status={part.kind === 'needs-you' ? 'needs-you' : 'running'} size={10} label={null} />
        )}
        <T
          size={font.caption}
          tone={part.kind === 'needs-you' ? 'need' : part.kind === 'working' ? 'accent' : 'text2'}
          weight={part.kind === 'needs-you' ? '600' : undefined}
          numberOfLines={1}
          maxFontSizeMultiplier={ROW_FONT_LIMIT}
        >
          {label}
        </T>
      </View>
    </Pressable>
  )
}
