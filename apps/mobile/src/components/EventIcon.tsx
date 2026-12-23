import { EVENT_MARKS, type EventIcon as IconName, type EventMark } from '@ramu/shared/chat/eventMarks'
import { Archive, CircleCheck, Hourglass, MessageSquare, Play, RotateCcw, type LucideIcon } from '../icons'
import { useTheme } from '../theme'

const ICONS: Record<IconName, LucideIcon> = { Archive, CircleCheck, Hourglass, MessageSquare, Play, RotateCcw }

/** The mark of what a small event row says happened, as on the desktop. */
export function EventIcon({ mark }: { mark: EventMark }) {
  const { c } = useTheme()
  const Icon = ICONS[EVENT_MARKS[mark].icon]
  return <Icon size={14} color={c.text2} />
}
