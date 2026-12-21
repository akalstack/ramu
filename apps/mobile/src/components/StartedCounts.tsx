import {
  startedChip,
  startedCounts,
  startedSplit,
  startedThreads,
  type StartedCounts,
} from '@ramu/shared/chat/startedThreads'
import { threadSummary } from '@ramu/shared/chat/threadSummary'
import { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { useSay } from '../i18n'
import { startedSummary } from '../runtime/startedSummary'
import { useStoreFields, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, ROW_FONT_LIMIT } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { T } from './ui'

/**
 * The threads `chat` leads on its host, as the desktop's summary lists them, read from the live list the phone keeps:
 * those still open, the ones that need the person first, and those done, apart.
 */
export function useLedThreads(chat: Chat) {
  const chats = useStoreValue((store) => store.chats)
  const { computerId, taskId } = chat
  return useMemo(() => {
    const { threads } = threadSummary(
      taskId,
      // The shared rule reads the host's own ids, which the links between threads use.
      chats
        .filter((other) => other.computerId === computerId)
        .map((other) => ({ ...other, id: other.taskId, chat: other })),
      (other) => other.goal ?? other.goalState,
    )
    return {
      open: threads.flatMap(({ task, group }) => (group === 'done' ? [] : [{ chat: task.chat, group }])),
      done: threads.filter(({ group }) => group === 'done').map(({ task }) => task.chat),
    }
  }, [chats, computerId, taskId])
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
            (other) => other.goal ?? other.goalState,
          ).open,
        )
      : NONE,
  )
}

/** The full split, "2 working · 6 waiting · 1 needs you", with needs you in its colour. Nothing when none is open. */
export function StartedSplit({ counts, size = font.caption }: { counts: StartedCounts; size?: number }) {
  const say = useSay()
  const parts = startedSummary(counts)
  if (!parts.length) return null
  return (
    <T size={size} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }} maxFontSizeMultiplier={ROW_FONT_LIMIT}>
      {parts.map((part, index) => (
        <T key={part.kind} size={size} tone={part.tone} weight={part.strong ? '600' : undefined}>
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
