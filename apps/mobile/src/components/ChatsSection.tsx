import { useCallback, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ConversationGroup } from '@ramu/shared/chat/conversations'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { useSay } from '../i18n'
import { MessagesSquare, Plus, Power } from '../icons'
import { useLatestStore, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { RamuGlyph } from './AnimatedMark'
import { BrandIcon } from './Logos'
import { Disclosure } from './Motion'
import { SheetGroup, SheetOption } from './SheetOptions'
import { StatusGlyph } from './StatusGlyph'
import { IconButton, Row, Sheet, T } from './ui'

/** Whether the Chats section is folded, remembered on this phone. */
export const CHATS_FOLDED_KEY = 'pref-device:chatsFolded'

/**
 * Whether each host keeps chats in the app, from the settings the phone already reads: undefined until a host's
 * settings arrive, and false on a host too old to have chats (its settings do not name them).
 */
export function useInAppChat(): (host: string) => boolean | undefined {
  const preferences = useStore().appPreferences
  return useCallback(
    (host: string) => {
      const known = preferences[host]
      return known ? known.inAppChat === true : undefined
    },
    [preferences],
  )
}

/**
 * Each linked chat app's kind on the hosts that list its conversations, so a group shows that app's mark: read once per
 * host when the list first shows one of its chat apps, never polled.
 */
export function useChannelKinds(
  hosts: readonly string[],
): (host: string, channelId: string) => ChannelKind | undefined {
  const { invoke, isOnline } = useStore()
  const [kinds, setKinds] = useState<ReadonlyMap<string, ChannelKind>>(new Map())
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const wanted = hosts.filter((host) => !asked.has(host) && isOnline(host)).join('\n')
  useEffect(() => {
    if (!wanted) return
    const ask = wanted.split('\n')
    setAsked((current) => new Set([...current, ...ask]))
    for (const host of ask)
      invoke(host, 'channels.list').then(
        ({ channels }) =>
          setKinds((current) => {
            const next = new Map(current)
            for (const channel of channels) next.set(`${host}:${channel.id}`, channel.kind)
            return next
          }),
        // Without its kind a group keeps the plain chat mark beside its name.
        () => {},
      )
  }, [wanted, invoke])
  return (host, channelId) => kinds.get(`${host}:${channelId}`)
}

/** Starts a chat on `host` (turning chats on there when they are off) and opens it, as New thread opens a thread. */
function useStartChat() {
  const latest = useLatestStore()
  const router = useRouter()
  const say = useSay()
  return (host: string) =>
    void (async () => {
      const { taskId } = await latest().invoke(host, 'chats.start')
      await latest().refresh(host, true)
      router.push({ pathname: '/chat/[id]', params: { id: latest().resolveChat(host, taskId) } })
    })().catch((error: unknown) =>
      showError(`${say('Could not start a chat')}: ${error instanceof Error ? error.message : String(error)}`, {
        again: true,
      }),
    )
}

/**
 * The "Chats" heading that leads the Threads tab: a tap folds it, and folded it carries the mark of a chat that needs
 * the person or works. "+" starts a chat; a long press on the heading (or VoiceOver's actions) offers turning chats
 * off on that host, which is rare enough not to need a button of its own.
 */
export function ChatsHead({
  host,
  folded,
  attention,
}: {
  host: string
  folded: boolean
  attention: 'needs-you' | 'running' | null
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const start = useStartChat()
  const [menu, setMenu] = useState(false)
  const turnOff = () => {
    setMenu(false)
    store
      .invoke(host, 'chats.enable', false)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error), { again: true }))
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.s, paddingTop: space.s }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={say('Chats')}
        accessibilityState={{ expanded: !folded }}
        onPress={() => store.setDraft(CHATS_FOLDED_KEY, folded ? '0' : '1')}
        onLongPress={() => setMenu(true)}
        accessibilityActions={[{ name: 'turnOff', label: say('Turn off chat in Ramu') }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'turnOff') setMenu(true)
        }}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.xs,
          paddingLeft: space.l,
          paddingVertical: space.s,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <T
          size={font.caption}
          weight="600"
          tone="text2"
          style={{ flexShrink: 1, letterSpacing: 0.3, textTransform: 'uppercase' }}
        >
          {say('Chats')}
        </T>
        <Disclosure open={!folded} size={12} color={c.text2} />
        {folded && attention ? (
          <StatusGlyph
            status={attention}
            size={12}
            label={attention === 'needs-you' ? say('A chat needs you') : say('A chat is working')}
          />
        ) : null}
      </Pressable>
      <IconButton icon={Plus} size={32} label={say('New chat')} onPress={() => start(host)} />
      <Sheet open={menu} onClose={() => setMenu(false)} title={say('Chats')}>
        <SheetGroup>
          <SheetOption icon={Power} title={say('Turn off chat in Ramu')} onPress={turnOff} />
        </SheetGroup>
      </Sheet>
    </View>
  )
}

/** A group's quiet name under Chats: Ramu's mark for the chats in the app, or a chat app's name and mark. */
export function ChatsGroupLabel({
  group,
  hostName,
  kind,
}: {
  group: ConversationGroup<Chat>
  /** Set when several hosts are shown, so each host's chats in the app say where they are. */
  hostName: string | undefined
  kind: ChannelKind | undefined
}) {
  const { c } = useTheme()
  const say = useSay()
  const name = group.kind === 'in-app' ? (hostName ? say('Chat on {0}', { 0: hostName }) : say('Chat')) : group.name
  return (
    <View
      accessibilityRole="header"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: space.l,
        paddingTop: space.s,
        paddingBottom: 2,
      }}
    >
      {group.kind === 'in-app' ? (
        <RamuGlyph size={12} color={c.text2} />
      ) : kind ? (
        <BrandIcon brand={kind} size={12} />
      ) : (
        <MessagesSquare size={12} color={c.text2} strokeWidth={1.8} />
      )}
      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
        {name}
      </T>
    </View>
  )
}

/** The quiet row that starts the first chat on a host that keeps chats in the app and has none yet. */
export function StartChatRow({ host }: { host: string }) {
  const { c } = useTheme()
  const say = useSay()
  const start = useStartChat()
  return (
    <Row onPress={() => start(host)} style={{ paddingVertical: 11 }}>
      <Plus size={16} color={c.text2} strokeWidth={1.8} />
      <T size={font.control} tone="text2">
        {say('Start a chat')}
      </T>
    </Row>
  )
}
