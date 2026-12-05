import type { RamuTopic } from '@ramu/shared/types'
import { Tabs } from '@/components/ui/tabs'
import { NeedsYouTabsList } from '../needs-you/NeedsYouParts'

/** The main chat's tab. */
const MAIN_TAB = 'ramu'

/**
 * Ramu's page tabs: `Ramu · <topic> · <topic>`, each with what needs the person from its threads. Nothing shows while
 * there are no topics, so the page keeps one row.
 */
export function TopicTabsList({
  topics,
  counts,
  value,
  onValueChange,
}: {
  topics: Pick<RamuTopic, 'id' | 'title'>[]
  counts: { main: number; topics: Record<string, number> }
  value: string | null
  onValueChange: (topicId: string | null) => void
}) {
  if (!topics.length) return null
  return (
    <Tabs
      value={value ?? MAIN_TAB}
      onValueChange={(next) => onValueChange(next === MAIN_TAB ? null : String(next))}
      className="h-full gap-0"
    >
      <NeedsYouTabsList
        tabs={[
          { id: MAIN_TAB, label: 'Ramu', count: counts.main },
          ...topics.map((topic) => ({ id: topic.id, label: topic.title, count: counts.topics[topic.id] ?? 0 })),
        ]}
      />
    </Tabs>
  )
}

/** A topic's name from a message: its first few words, as a starting point the person edits. */
export function topicTitleFrom(text: string): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').slice(0, 5).join(' ')
  const clipped = words.length > 60 ? words.slice(0, 60).trimEnd() : words
  return clipped.charAt(0).toUpperCase() + clipped.slice(1)
}
