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
  /** Whether anyone besides the owner may ask there, so "Others can use this too" means something. */
  canAsk: boolean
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
            canAsk: channel.canAsk.length > 0,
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
  return inApp ? [...apps, { id: IN_APP_CHAT_ID, name: say('Projects in Ramu'), canAsk: false }] : apps
}

/**
 * Where a server or skill works, the phone's way: Everywhere, the projects the desktop chose, or only chosen chat apps,
 * each app a switch; a server also says per app whether people other than its owner may use it.
 */
export function WhereItWorks({
  place,
  chosen,
  others,
  chatApps,
  disabled,
  onPlace,
  onChatApp,
  onOthers,
}: {
  /** '' for everywhere, a project id, or `CHAT_APPS_PLACE`. */
  place: string
  /** The chat apps it is kept to or listed in. */
  chosen: readonly string[]
  /** A server's chat apps whose other people may use it; absent for a skill. */
  others?: readonly string[]
  chatApps: readonly ChatApp[]
  disabled: boolean
  onPlace: (place: '' | typeof CHAT_APPS_PLACE) => void
  /** The switch stays where it was put while what these return is under way; `false` takes it back. */
  onChatApp: (id: string, on: boolean) => unknown
  onOthers?: (id: string, on: boolean) => unknown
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
          others ? say('In a chat app a server runs only for your own messages unless others can use it.') : undefined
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
      {inChatApps || others ? (
        <SheetGroup title={say('Projects')}>
          {chatApps.flatMap((app) => {
            const listed = chosen.includes(app.id)
            const reached = everywhere || listed
            const last = inChatApps && listed && chosen.length === 1
            return [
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
              />,
              ...(others && onOthers && reached && app.canAsk
                ? [
                    <SheetOption
                      key={`${app.id}:others`}
                      title={say('Others can use this too')}
                      help={say('People who can ask in {0}', { 0: app.name })}
                      disabled={disabled}
                      trailing={
                        <Toggle
                          accessibilityLabel={say('Others in {0} can use it', { 0: app.name })}
                          value={others.includes(app.id)}
                          disabled={disabled}
                          onValueChange={(on) => onOthers(app.id, on)}
                        />
                      }
                      onPress={() => onOthers(app.id, !others.includes(app.id))}
                    />,
                  ]
                : []),
            ]
          })}
        </SheetGroup>
      ) : null}
    </>
  )
}
