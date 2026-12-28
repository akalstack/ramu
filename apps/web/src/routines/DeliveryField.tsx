import { useEffect, useState } from 'react'
import {
  CHAT_ID_HINTS,
  canEnterChatId,
  chatTargetKey,
  targetsByApp,
  typedChatTarget,
} from '@ramu/shared/chat/chatTargets'
import { CHANNEL_APP_NAMES, type ChannelKind, type ChatTarget } from '@ramu/shared/types'
import { Input } from '@/components/ui/input'
import { Dropdown } from '../Menu'
import { FormRow } from './FormCard'
import { invokerFor } from '../ipc'
import { t } from '../i18n'

/** The picker's value for typing an id of an app's chat that is not listed. */
const TYPED = 'typed:'
/** Its value for the conversation that asked for the routine. */
const ASKED = 'asked'

/** Where a routine's message goes: to the person, or into a chat of a linked app. */
export function DeliveryField({
  hostId,
  value,
  onChange,
  asked,
  toAsked,
  onAsked,
}: {
  hostId: string
  value: ChatTarget | undefined
  onChange: (value: ChatTarget | undefined) => void
  /** The chat app conversation that asked for the routine, offered beside the listed chats. */
  asked: { title: string } | null
  toAsked: boolean
  onAsked: () => void
}) {
  const [targets, setTargets] = useState<ChatTarget[]>([])
  const [apps, setApps] = useState<ChannelKind[]>([])
  const [typing, setTyping] = useState<ChannelKind | null>(null)
  useEffect(() => {
    let disposed = false
    const invoke = invokerFor(hostId)
    // A host without chat apps, or too old to list chats, offers only the person.
    void invoke('channels.chatTargets').then(
      (list) => !disposed && setTargets(list),
      () => !disposed && setTargets([]),
    )
    void invoke('channels.list').then(
      ({ channels }) => !disposed && setApps([...new Set(channels.map((channel) => channel.kind))]),
      () => !disposed && setApps([]),
    )
    return () => {
      disposed = true
    }
  }, [hostId])
  const groups = targetsByApp(targets, typing ? undefined : value)
  const typable = apps.filter((app) => canEnterChatId(app, 'direct'))
  if (!groups.length && !typable.length && !asked)
    return (
      <FormRow
        label={t('Send to')}
        hint={t('Sent to you, as a notification and in Needs you. Link a chat app to post into a group.')}
      >
        {t('Me')}
      </FormRow>
    )
  return (
    <>
      <FormRow label={t('Send to')}>
        <Dropdown
          label={t('Send to')}
          value={typing ? `${TYPED}${typing}` : value ? chatTargetKey(value) : toAsked ? ASKED : ''}
          onChange={(key) => {
            const app = key.startsWith(TYPED) ? (key.slice(TYPED.length) as ChannelKind) : null
            setTyping(app)
            if (key === ASKED) onAsked()
            else if (app) onChange(typedChatTarget(app, ''))
            else onChange(key ? (targets.find((target) => chatTargetKey(target) === key) ?? value) : undefined)
          }}
          options={[
            { value: '', label: t('Me') },
            ...(asked ? [{ value: ASKED, label: asked.title, tag: t('Asked for here') }] : []),
            ...[...new Set([...groups.map((group) => group.channel), ...typable])].flatMap((app) => [
              ...(groups.find((group) => group.channel === app)?.targets ?? []).map((target) => ({
                value: chatTargetKey(target),
                label: target.name,
                group: CHANNEL_APP_NAMES[app],
                tag: t(target.kind === 'group' ? 'Group' : 'Direct'),
              })),
              ...(typable.includes(app)
                ? [{ value: `${TYPED}${app}`, label: t('Enter a chat id…'), group: CHANNEL_APP_NAMES[app] }]
                : []),
            ]),
          ]}
        />
      </FormRow>
      {typing && (
        <FormRow label={t('Chat id')} hint={t(CHAT_ID_HINTS[typing]!)}>
          <Input
            aria-label={t('Chat id')}
            className="w-56"
            value={value?.name ?? ''}
            maxLength={100}
            onChange={(event) => onChange(typedChatTarget(typing, event.target.value))}
          />
        </FormRow>
      )}
    </>
  )
}
