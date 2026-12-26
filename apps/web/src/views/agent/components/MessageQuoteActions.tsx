import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { GitBranch, MessageCircleDashed, MessageSquarePlus, MessagesSquarePlus, Plus, Quote } from '@/icons'
import { formatKeys } from '../../../commands'
import { ICON_BUTTON_CLASS } from '../styles'

export type MessageAction = 'quote' | 'aside' | 'quote-new' | 'fork' | 'start-thread'
export const MESSAGE_ACTION_EVENT = 'ramu:message-action'
export interface MessageActionDetail {
  action: MessageAction
  text: string
  from: 'assistant' | 'user'
  /** The message's event number in its thread, for Fork from here. */
  seq?: number
}

/**
 * The selection toolbar's actions for a whole message, beside Copy. They bubble a DOM event up to the chat that renders
 * the message (AgentView), so the memoized transcript rows need no callbacks.
 */
export function MessageQuoteActions({
  text,
  from = 'assistant',
  chat = false,
}: {
  text: string
  from?: 'assistant' | 'user'
  /** In one of the person's chats, where the quote goes to a new chat. */
  chat?: boolean
}) {
  useLanguage()
  const fire = (action: MessageAction) => (event: React.MouseEvent<HTMLElement>) =>
    event.currentTarget.dispatchEvent(
      new CustomEvent<MessageActionDetail>(MESSAGE_ACTION_EVENT, {
        bubbles: true,
        detail: { action, text: text.slice(0, 20_000), from },
      }),
    )
  const items = [
    { action: 'quote', icon: Quote, label: translate('Quote in your message'), keys: 'mod+shift+q' },
    {
      action: 'aside',
      icon: MessageCircleDashed,
      label: translate('Ask aside about this message'),
      keys: 'mod+shift+a',
    },
    {
      action: 'quote-new',
      icon: chat ? Plus : MessagesSquarePlus,
      label: chat ? translate('Quote in new project') : translate('Quote in new thread'),
    },
  ] as const
  return (
    <>
      {items.map(({ action, icon: Icon, label, ...item }) => (
        <Button
          key={action}
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} copy-btn`}
          aria-label={label}
          title={'keys' in item ? `${label} (${formatKeys(item.keys)})` : label}
          onClick={fire(action)}
        >
          <Icon />
        </Button>
      ))}
    </>
  )
}

/** **Fork from here** on a reply: a new thread that knows the conversation up to this reply (event `seq`). */
export function ForkFromHereButton({ seq }: { seq: number }) {
  useLanguage()
  const label = translate('Fork from here')
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={`${ICON_BUTTON_CLASS} copy-btn`}
      aria-label={label}
      title={translate('Fork from here: try another direction in a new thread')}
      onClick={(event) =>
        event.currentTarget.dispatchEvent(
          new CustomEvent<MessageActionDetail>(MESSAGE_ACTION_EVENT, {
            bubbles: true,
            detail: { action: 'fork', text: '', from: 'assistant', seq },
          }),
        )
      }
    >
      <GitBranch />
    </Button>
  )
}

/**
 * **Start a thread from this** on a reply in a chat: the person picks a project, and a thread starts there with the
 * reply as its brief and reports back to the chat. A chat has no branch to fork; its dialog still offers Fork chat.
 */
export function StartThreadButton({ seq, text }: { seq: number; text: string }) {
  useLanguage()
  const label = translate('Start a thread from this')
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={`${ICON_BUTTON_CLASS} copy-btn`}
      aria-label={label}
      title={label}
      onClick={(event) =>
        event.currentTarget.dispatchEvent(
          new CustomEvent<MessageActionDetail>(MESSAGE_ACTION_EVENT, {
            bubbles: true,
            detail: { action: 'start-thread', text: text.slice(0, 20_000), from: 'assistant', seq },
          }),
        )
      }
    >
      <MessageSquarePlus />
    </Button>
  )
}
