import { useRef } from 'react'
import { messageActionEntries, type MessageActionKind } from '@ramu/shared/chat/messageActions'
import { t as translate, useLanguage } from '../../../i18n'
import { Ellipsis, GitBranch, MessageCircleDashed, MessageSquarePlus, MessagesSquarePlus, Plus, Quote } from '@/icons'
import { formatKeys } from '../../../commands'
import { useViewOnly } from '../../../composer/useViewOnly'
import { Menu, type MenuEntry } from '../../../Menu'
import { ICON_BUTTON_CLASS } from '../styles'

export type MessageAction = Extract<MessageActionKind, 'quote' | 'aside' | 'quote-new' | 'fork' | 'start-thread'>
export const MESSAGE_ACTION_EVENT = 'ramu:message-action'
export interface MessageActionDetail {
  action: MessageAction
  text: string
  from: 'assistant' | 'user'
  /** The message's event number in its thread, for Fork from here. */
  seq?: number
}

const ICONS = {
  quote: Quote,
  aside: MessageCircleDashed,
  'quote-new': MessagesSquarePlus,
  fork: GitBranch,
  'start-thread': MessageSquarePlus,
} as const
const KEYS: Partial<Record<MessageAction, string>> = { quote: 'mod+shift+q', aside: 'mod+shift+a' }
const inMenu = (kind: MessageActionKind): kind is MessageAction => kind in ICONS

/**
 * The rest of what a reply can do, behind ⋯ beside Copy, in the order the phone lists it. An action bubbles a DOM event
 * up to the chat that renders the message (AgentView), so the memoized transcript rows need no callbacks.
 */
export function MessageMore({
  text,
  seq,
  chat = false,
}: {
  text: string
  /** The reply's event number in its thread, where a thread can start from it; absent elsewhere. */
  seq?: number
  /** In one of the person's chats, where the quote goes to a new chat and a reply starts a thread instead of a fork. */
  chat?: boolean
}) {
  useLanguage()
  const readOnly = useViewOnly()
  const place = useRef<HTMLSpanElement>(null)
  const fire = (action: MessageAction) => {
    const detail: MessageActionDetail = { action, text: text.slice(0, 20_000), from: 'assistant' }
    if (seq !== undefined) detail.seq = seq
    place.current?.dispatchEvent(new CustomEvent(MESSAGE_ACTION_EVENT, { bubbles: true, detail }))
  }
  const items = (): MenuEntry[] =>
    messageActionEntries(
      { text, from: 'assistant', seq },
      { readOnly, hasSession: true, inChat: chat, canFork: !chat, canStartThread: chat },
    ).flatMap(({ kind, label }) => {
      if (!inMenu(kind)) return []
      const Icon = kind === 'quote-new' && chat ? Plus : ICONS[kind]
      const keys = KEYS[kind]
      return [
        {
          key: kind,
          label: (
            <>
              <Icon size={14} /> {translate(label)}
            </>
          ),
          ...(keys ? { keys: formatKeys(keys) } : {}),
          onSelect: () => fire(kind),
        },
      ]
    })
  return (
    <span ref={place} className="contents">
      <Menu
        variant="ghost"
        label={translate('More actions')}
        icon={<Ellipsis size={14} />}
        className={`${ICON_BUTTON_CLASS} copy-btn`}
        items={items}
      />
    </span>
  )
}
