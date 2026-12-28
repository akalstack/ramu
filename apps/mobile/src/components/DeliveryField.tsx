import { useEffect, useState } from 'react'
import { MessagesSquare } from '../icons'
import {
  CHAT_ID_HINTS,
  canEnterChatId,
  chatTargetKey,
  chatTargetTitle,
  targetsByApp,
  typedChatTarget,
} from '@ramu/shared/chat/chatTargets'
import { CHANNEL_APP_NAMES, type ChannelKind, type ChatTarget } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Field } from './RoutineFields'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, T, TextField } from './ui'
import { font } from '../theme'
import { PickSheet } from './PickSheet'

/** Where a routine's message goes: to the person, or into a chat of an app linked to the computer. */
export function DeliveryField({
  computerId,
  online,
  value,
  onChange,
  asked,
  toAsked,
  onAsked,
}: {
  computerId: string
  online: boolean
  value: ChatTarget | undefined
  onChange: (value: ChatTarget | undefined) => void
  /** The chat app conversation that asked for the routine, offered beside the listed chats. */
  asked: { title: string } | null
  toAsked: boolean
  onAsked: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [targets, setTargets] = useState<ChatTarget[]>([])
  const [apps, setApps] = useState<ChannelKind[]>([])
  const [typing, setTyping] = useState<ChannelKind | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!online) return
    let alive = true
    // A computer without chat apps, or too old to list chats, offers only the person.
    store.invoke(computerId, 'channels.chatTargets').then(
      (list) => alive && setTargets(list),
      () => alive && setTargets([]),
    )
    store.invoke(computerId, 'channels.list').then(
      ({ channels }) => alive && setApps([...new Set(channels.map((channel) => channel.kind))]),
      () => alive && setApps([]),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads again only for another computer or once it is back
  }, [computerId, online])
  const groups = targetsByApp(targets, typing ? undefined : value)
  const typable = apps.filter((app) => canEnterChatId(app, 'direct'))
  if (!groups.length && !typable.length && !value && !asked)
    return (
      <T size={font.control} tone="text2">
        {say('Sent to you, as a notification and in Needs you. Link a chat app to post into a group.')}
      </T>
    )
  const pick = (target?: ChatTarget) => {
    setTyping(null)
    onChange(target)
    setOpen(false)
  }
  const enter = (app: ChannelKind) => {
    setTyping(app)
    onChange(typedChatTarget(app, ''))
    setOpen(false)
  }
  const sections = [...new Set([...groups.map((group) => group.channel), ...typable])]
  return (
    <Field label={say('Send to')}>
      <Button
        kind="link"
        title={
          typing
            ? `${CHANNEL_APP_NAMES[typing]} · ${say('Chat id')}`
            : value
              ? chatTargetTitle(value)
              : toAsked && asked
                ? asked.title
                : say('Me')
        }
        onPress={() => setOpen(true)}
        style={{ alignSelf: 'flex-start' }}
      />
      {typing ? (
        <TextField
          label={say('Chat id')}
          help={say(CHAT_ID_HINTS[typing]!)}
          value={value?.name ?? ''}
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(text) => onChange(typedChatTarget(typing, text))}
        />
      ) : null}
      <PickSheet open={open} onClose={() => setOpen(false)} title={say('Send to')}>
        <SheetGroup>
          <SheetOption icon={MessagesSquare} title={say('Me')} selected={!value && !toAsked} onPress={() => pick()} />
          {asked ? (
            <SheetOption
              icon={MessagesSquare}
              title={asked.title}
              help={say('Asked for here')}
              selected={toAsked}
              onPress={() => {
                setTyping(null)
                onAsked()
                setOpen(false)
              }}
            />
          ) : null}
        </SheetGroup>
        {sections.map((app) => (
          <SheetGroup key={app} title={CHANNEL_APP_NAMES[app]}>
            {groups
              .find((group) => group.channel === app)
              ?.targets.map((target) => (
                <SheetOption
                  key={target.chatId}
                  icon={MessagesSquare}
                  title={target.name}
                  help={say(target.kind === 'group' ? 'Group' : 'Direct')}
                  selected={!typing && !!value && chatTargetKey(target) === chatTargetKey(value)}
                  onPress={() => pick(target)}
                />
              ))}
            {typable.includes(app) ? (
              <SheetOption title={say('Enter a chat id…')} selected={typing === app} onPress={() => enter(app)} />
            ) : null}
          </SheetGroup>
        ))}
      </PickSheet>
    </Field>
  )
}
