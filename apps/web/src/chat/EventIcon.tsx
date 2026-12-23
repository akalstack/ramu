import { EVENT_MARKS, type EventIcon as IconName, type EventMark } from '@ramu/shared/chat/eventMarks'
import { Archive, CircleCheck, Hourglass, MessageSquare, Play, RotateCcw, type LucideIcon } from '@/icons'

const ICONS: Record<IconName, LucideIcon> = { Archive, CircleCheck, Hourglass, MessageSquare, Play, RotateCcw }

/** The mark of what a small event row says happened. */
export function EventIcon({ mark }: { mark: EventMark }) {
  const Icon = ICONS[EVENT_MARKS[mark].icon]
  return <Icon />
}
