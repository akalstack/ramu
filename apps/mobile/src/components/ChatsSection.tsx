import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { chatAppFoldKey, projectGroupFoldKey, type ConversationGroup } from '@ramu/shared/chat/conversations'
import { TIDY_UP_MIN } from '@ramu/shared/chat/tidyUp'
import type { ProjectGroup } from '@ramu/shared/types'
import { shortHostName } from '@ramu/shared/hostLabel'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { useSay } from '../i18n'
import {
  ArrowDown,
  ArrowUp,
  LayoutList,
  MessagesSquare,
  NewThreadGlyph,
  Pencil,
  Plus,
  Power,
  ProjectGlyph,
  X,
} from '../icons'
import { noteOpenedChat, whereNewChat } from '../runtime/newChat'
import { groupBeside, groupsOf, removeGroup, swapGroups, tidiedProjects } from '../runtime/projectGroups'
import { useLatestStore, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { BrandIcon } from './Logos'
import { Disclosure } from './Motion'
import { SheetGroup, SheetOption } from './SheetOptions'
import { StatusGlyph } from './StatusGlyph'
import { IconButton, Row, Sheet, T } from './ui'
import { TouchRow } from './TouchRow'
import { afterDismissals } from '../runtime/presentation'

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

/**
 * New, where the Threads tab starts work: with chats on for one of `hosts`, its press opens a sheet offering New chat
 * and New thread, so the person picks each time, as on the desktop; with chats off it opens New thread at once. The chat
 * opens where `newChatHost` says, with a list narrowed to one host asking for that one, and its own screen lets the
 * person pick another; `here` is the phone's selected host.
 */
export function useNewWork(
  hosts: readonly string[],
  here: string,
): { label: string; press: () => void; startChat: () => void; sheet: ReactNode; chats: boolean } {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const inAppOn = useInAppChat()
  const at = whereNewChat(store, inAppOn, here, hosts.length === 1 ? hosts[0]! : null)
  const thread = () => router.push('/new')
  if (!at) return { label: say('New thread'), press: thread, startChat: thread, sheet: null, chats: false }
  /** Nothing is made on the host until the chat's first message is sent. */
  const start = () => {
    noteOpenedChat(store, at)
    router.push({ pathname: '/new-chat', params: { host: at.host } })
  }
  const close = () => setOpen(false)
  const pick = (run: () => void) => () => {
    close()
    afterDismissals(run)
  }
  return {
    label: say('New project or thread'),
    chats: true,
    press: () => setOpen(true),
    startChat: start,
    sheet: (
      <Sheet open={open} onClose={close} title={say('New project or thread')} fit>
        <SheetGroup>
          <SheetOption icon={ProjectGlyph} title={say('New project')} onPress={pick(start)} />
          <SheetOption icon={NewThreadGlyph} title={say('New thread')} onPress={pick(thread)} />
        </SheetGroup>
      </Sheet>
    ),
  }
}

/**
 * The "Chats" heading that leads the Threads tab: a tap folds it, and folded it carries the mark of a chat that needs
 * the person or works. "+" starts a chat; a long press on the heading (or VoiceOver's actions) offers Collapse all or
 * Expand all for the chats with threads under them, Tidy up, and turning chats off on that host, which are rare enough not to
 * need buttons of their own.
 */
export function ChatsHead({
  host,
  folded,
  attention,
  onStart,
  right,
}: {
  /** Where Turn off turns chats off. */
  host: string
  folded: boolean
  attention: 'needs-you' | 'running' | null
  /** Opens New chat where one starts. */
  onStart: () => void
  /** A short note before "+", such as the list syncing. */
  right?: ReactNode
}) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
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
        accessibilityLabel={say('Projects')}
        accessibilityState={{ expanded: !folded }}
        onPress={() => store.setDraft(CHATS_FOLDED_KEY, folded ? '0' : '1')}
        onLongPress={() => setMenu(true)}
        accessibilityActions={[{ name: 'turnOff', label: say('Turn off projects in Ramu') }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'turnOff') setMenu(true)
        }}
        style={({ pressed }) => ({
          // Keeps its own width, so a long note beside it shortens rather than the heading.
          flexGrow: 1,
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
          {say('Projects')}
        </T>
        <Disclosure open={!folded} size={12} color={c.text2} />
        {folded && attention ? (
          <StatusGlyph
            status={attention}
            size={12}
            label={attention === 'needs-you' ? say('A conversation needs you') : say('A conversation is working')}
          />
        ) : null}
      </Pressable>
      {right}
      <IconButton icon={Plus} size={32} label={say('New project')} onPress={onStart} />
      <Sheet open={menu} onClose={() => setMenu(false)} title={say('Projects')}>
        <SheetGroup>
          {tidiedProjects(store.chats).length >= TIDY_UP_MIN ? (
            <SheetOption
              icon={LayoutList}
              title={say('Tidy up…')}
              onPress={() => {
                setMenu(false)
                afterDismissals(() => router.push('/tidy-up'))
              }}
            />
          ) : null}
          <SheetOption icon={Power} title={say('Turn off projects in Ramu')} onPress={turnOff} />
        </SheetGroup>
      </Sheet>
    </View>
  )
}

/** Where this phone remembers that a chat app's group is folded. */
export const chatAppFoldedKey = (group: Pick<ConversationGroup<Chat>, 'key'>) => `pref-device:${chatAppFoldKey(group)}`

/**
 * One linked chat app's heading under Chats: its mark, name and count ("Telegram · 4"). A tap folds its conversations
 * away, remembered on this phone; folded, it carries the mark of a chat inside that needs the person or works.
 */
export function ChatAppHead({
  group,
  count,
  folded,
  attention,
  hostName,
  kind,
  right,
}: {
  group: ConversationGroup<Chat>
  count: number
  folded: boolean
  attention: 'needs-you' | 'running' | null
  /** Set when another shown host links an app of the same name, so each says where it is. */
  hostName: string | undefined
  kind: ChannelKind | undefined
  /** A short note at the end, outside the button so it is read on its own. */
  right?: ReactNode
}) {
  const { c } = useTheme()
  const store = useStore()
  return (
    <GroupHeadRow
      name={hostName ? `${group.name} · ${shortHostName(hostName)}` : group.name}
      count={count}
      folded={folded}
      attention={attention}
      icon={
        kind ? <BrandIcon brand={kind} size={12} /> : <MessagesSquare size={12} color={c.text2} strokeWidth={1.8} />
      }
      onPress={() => store.setDraft(chatAppFoldedKey(group), folded ? '0' : '1')}
      right={right}
    />
  )
}

/** A folding group's heading: its mark and name, and folded the mark of a chat inside that needs the person or works. */
function GroupHeadRow({
  name,
  count,
  folded,
  attention,
  icon,
  onPress,
  onMenu,
  right,
}: {
  name: string
  count: number
  folded: boolean
  attention: 'needs-you' | 'running' | null
  icon: ReactNode
  onPress: () => void
  /** Opens its menu, on a long press. */
  onMenu?: () => void
  right?: ReactNode
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <TouchRow
        height={36}
        accessibilityRole="button"
        accessibilityLabel={`${name} · ${count}`}
        accessibilityState={{ expanded: !folded }}
        onPress={onPress}
        {...(onMenu
          ? {
              onLongPress: onMenu,
              accessibilityActions: [{ name: 'menu', label: say('Group actions') }],
              onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
                if (event.nativeEvent.actionName === 'menu') onMenu()
              },
            }
          : {})}
        style={(pressed) => ({
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          minHeight: 36,
          paddingHorizontal: space.l,
          paddingTop: space.xs,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        {icon}
        <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {name}
        </T>
        <Disclosure open={!folded} size={12} color={c.text2} />
        {folded && attention ? (
          <StatusGlyph
            status={attention}
            size={12}
            label={attention === 'needs-you' ? say('A conversation needs you') : say('A conversation is working')}
          />
        ) : null}
      </TouchRow>
      {right ? <View style={{ flexShrink: 1, paddingRight: space.l, paddingTop: space.xs }}>{right}</View> : null}
    </View>
  )
}

/** Where this phone remembers that one of the person's groups is folded. */
export const ownGroupFoldedKey = (group: Pick<ProjectGroup, 'id'>) => `pref-device:${projectGroupFoldKey(group)}`

/**
 * The heading of a group the person made, as a chat app's is drawn. A long press (or VoiceOver's actions) offers its
 * name, its place among the groups and Ungroup.
 */
export function OwnGroupHead({
  group,
  count,
  folded,
  attention,
}: {
  group: ProjectGroup
  count: number
  folded: boolean
  attention: 'needs-you' | 'running' | null
}) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const latest = useLatestStore()
  const [menu, setMenu] = useState(false)
  const groups = groupsOf(store.chats)
  const pick = (run: () => void) => () => {
    setMenu(false)
    afterDismissals(run)
  }
  const step = (by: -1 | 1) => {
    const beside = groupBeside(groups, group.id, by)
    return beside === undefined ? undefined : pick(() => swapGroups(() => latest(), group.id, beside))
  }
  const [up, down] = [step(-1), step(1)]
  return (
    <>
      <GroupHeadRow
        name={group.name}
        count={count}
        folded={folded}
        attention={attention}
        icon={<LayoutList size={12} color={c.text2} strokeWidth={1.8} />}
        onPress={() => store.setDraft(ownGroupFoldedKey(group), folded ? '0' : '1')}
        onMenu={() => setMenu(true)}
      />
      <Sheet open={menu} onClose={() => setMenu(false)} title={group.name} fit>
        <SheetGroup>
          <SheetOption
            icon={Pencil}
            title={say('Rename…')}
            onPress={pick(() => router.push({ pathname: '/project-group', params: { group: group.id } }))}
          />
          {up ? <SheetOption icon={ArrowUp} title={say('Move up')} onPress={up} /> : null}
          {down ? <SheetOption icon={ArrowDown} title={say('Move down')} onPress={down} /> : null}
          <SheetOption icon={LayoutList} title={say('Tidy up…')} onPress={pick(() => router.push('/tidy-up'))} />
          <SheetOption icon={X} title={say('Ungroup')} onPress={pick(() => removeGroup(() => latest(), group.id))} />
        </SheetGroup>
      </Sheet>
    </>
  )
}

/** The quiet row that starts the first chat on a host that keeps chats in the app and has none yet. */
export function StartChatRow({ onStart }: { onStart: () => void }) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <Row onPress={onStart} style={{ paddingVertical: 11 }}>
      <ProjectGlyph size={16} color={c.text2} strokeWidth={1.8} />
      <T size={font.control} tone="text2">
        {say('Start a project')}
      </T>
    </Row>
  )
}
