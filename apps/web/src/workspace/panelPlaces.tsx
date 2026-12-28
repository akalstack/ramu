import { useMemo, type ReactNode } from 'react'
import {
  AppWindow,
  Bot,
  CalendarClock,
  FileDiff,
  Files,
  GitPullRequest,
  Globe,
  MessageCircleDashed,
  MessagesSquare,
  Monitor,
  Plug,
  Smartphone,
  SquareTerminal,
} from '@/icons'
import { OPEN_PLACE_LABELS, openPlaces, type FilledPlace, type OpenPlace } from '@ramu/shared/chat/openPlaces'
import { useViewOnly } from '../composer/useViewOnly'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { formatKeys, useShortcutOverrides } from '../shortcutOverrides'
import { useHost } from './HostProvider'
import { useWorkspace } from './workspace'

/** Each place's icon and the command whose shortcut opens it, with that command's default keys. */
export const PLACE_META: Record<OpenPlace, { icon: ReactNode; command?: string; keys?: string }> = {
  threads: { icon: <MessagesSquare size={14} /> },
  pulls: { icon: <GitPullRequest size={14} /> },
  changes: { icon: <FileDiff size={14} />, command: 'view.scm', keys: 'ctrl+shift+g' },
  outputs: { icon: <AppWindow size={14} /> },
  agents: { icon: <Bot size={14} />, command: 'chat.agents', keys: 'mod+alt+a' },
  routines: { icon: <CalendarClock size={14} /> },
  sources: { icon: <Plug size={14} /> },
  files: { icon: <Files size={14} />, command: 'view.explorer', keys: 'mod+shift+e' },
  terminal: { icon: <SquareTerminal size={14} />, command: 'term.toggle', keys: 'ctrl+`' },
  browser: { icon: <Globe size={14} />, command: 'browser.new', keys: 'mod+shift+l' },
  computer: { icon: <Monitor size={14} />, command: 'view.computer', keys: 'mod+alt+m' },
  device: { icon: <Smartphone size={14} /> },
  aside: { icon: <MessageCircleDashed size={14} />, command: 'chat.aside', keys: 'mod+shift+a' },
}

/** One thing the panel can open for the conversation on screen. */
export interface PlaceEntry {
  place: OpenPlace
  label: string
  icon: ReactNode
  /** Its shortcut as this keyboard labels it, the person's own when they changed it. */
  keys?: string
}

/** What the panel can open here, in order: the start list and the + menu both show exactly this. */
export function usePlaces({
  taskId,
  sessionId,
  threads,
  chat,
  has,
}: {
  taskId: string
  /** The conversation beside the panel; none before the first message. */
  sessionId?: string
  /** Whether this is a chat that has started threads. */
  threads: boolean
  chat: boolean
  has: ReadonlySet<FilledPlace>
}): PlaceEntry[] {
  useLanguage()
  const { id: host } = useHost()
  const viewOnly = useViewOnly()
  const bindings = useWorkspace().bindings[taskId]
  const [overrides] = useShortcutOverrides()
  // The browser runs in this computer's desktop app, so it is offered only for this computer's threads.
  const browser = typeof window.ramu?.invoke === 'function' && host === ownHostId()
  // A chat's Changes has its own picker of repositories. Elsewhere, a folder without Git has no changes to show.
  const git = chat || !bindings?.length || bindings.some((binding) => !binding.folderOnly)
  const session = !!sessionId
  const places = useMemo(
    () => openPlaces({ threads, files: !viewOnly, git, browser, session, has }),
    [threads, viewOnly, git, browser, session, has],
  )
  return places.map((place) => {
    const { icon, command, keys: usual } = PLACE_META[place]
    const keys = command && command in overrides ? overrides[command] : usual
    return { place, label: t(OPEN_PLACE_LABELS[place]), icon, keys: keys ? formatKeys(keys) : undefined }
  })
}
