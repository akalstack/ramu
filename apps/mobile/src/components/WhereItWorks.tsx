import { useEffect, useState } from 'react'
import { CHAT_APPS_PLACE, chatAppName } from '@ramu/shared/chatAppTools'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Toggle } from './ui'

/** A linked chat app as the choice names it. */
interface ChatApp {
  id: string
  name: string
}

/** The host's linked chat apps; empty while loading, offline or on a host without chat apps. */
export function useChatApps(hostId: string): ChatApp[] {
  const store = useStore()
  const say = useSay()
  const online = store.isOnline(hostId)
  const [apps, setApps] = useState<ChatApp[]>([])
  const [inApp, setInApp] = useState(false)
  useEffect(() => {
    if (!online) return
    let live = true
    store.invoke(hostId, 'channels.list').then(
      ({ channels, inAppChat }) => {
        const linked = channels.filter((channel) => channel.account)
        if (!live) return
        setApps(
          linked.map((channel) => ({
            id: channel.id,
            name: chatAppName(channel, linked),
          })),
        )
        setInApp(inAppChat !== undefined)
      },
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.invoke is stable; reloads per host and connection
  }, [hostId, online])
  // The person's chats inside the app are a chat place too, so a server or skill can be kept to them.
  return inApp ? [...apps, { id: IN_APP_CHAT_ID, name: say('Projects in Ramu') }] : apps
}

/**
 * Where a server or skill works, the phone's way: Everywhere, the projects the desktop chose, or only chosen chat apps,
 * each app a switch.
 */
export function WhereItWorks({
  place,
  chosen,
  server = false,
  chatApps,
  disabled,
  onPlace,
  onChatApp,
}: {
  /** '' for everywhere, a project id, or `CHAT_APPS_PLACE`. */
  place: string
  /** The chat apps it is kept to or listed in. */
  chosen: readonly string[]
  /** A server can be in chat apps beside its projects, and is chosen for other people one by one. */
  server?: boolean
  chatApps: readonly ChatApp[]
  disabled: boolean
  onPlace: (place: '' | typeof CHAT_APPS_PLACE) => void
  /** The switch stays where it was put while what these return is under way; `false` takes it back. */
  onChatApp: (id: string, on: boolean) => unknown
}) {
  const say = useSay()
  if (!chatApps.length) return null
  const everywhere = place === ''
  const inChatApps = place === CHAT_APPS_PLACE
  return (
    <>
      <SheetGroup
        title={say('Where it works')}
        footer={
          server
            ? say('In a chat app this is for your own messages. Choose what someone else can use in their entry there.')
            : undefined
        }
      >
        <SheetOption
          title={say('Everywhere')}
          selected={everywhere}
          disabled={disabled}
          onPress={() => !everywhere && onPlace('')}
        />
        {!everywhere && !inChatApps ? (
          <SheetOption title={say('Chosen repositories')} help={say('Change repositories on the desktop.')} selected />
        ) : null}
        <SheetOption
          title={say('Only in chat apps')}
          selected={inChatApps}
          disabled={disabled}
          onPress={() => !inChatApps && onPlace(CHAT_APPS_PLACE)}
        />
      </SheetGroup>
      {/* A skill is kept to chat apps or not at all; a server can be in chat apps beside its projects. */}
      {inChatApps || server ? (
        <SheetGroup title={say('Projects')}>
          {chatApps.map((app) => {
            const listed = chosen.includes(app.id)
            const reached = everywhere || listed
            const last = inChatApps && listed && chosen.length === 1
            return (
              <SheetOption
                key={app.id}
                title={app.name}
                help={everywhere ? say('Available everywhere') : undefined}
                disabled={disabled || everywhere || last}
                trailing={
                  <Toggle
                    accessibilityLabel={say('Use in {0}', { 0: app.name })}
                    value={reached}
                    disabled={disabled || everywhere || last}
                    onValueChange={(on) => onChatApp(app.id, on)}
                  />
                }
                onPress={() => onChatApp(app.id, !listed)}
              />
            )
          })}
        </SheetGroup>
      ) : null}
    </>
  )
}
