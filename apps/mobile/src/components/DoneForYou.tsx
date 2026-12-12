import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { AUTONOMY_POLICY } from '@ramu/shared/autonomy'
import { shipActivityText, shipUndoText } from '@ramu/shared/ship'
import type { AutonomyActivityEntry } from '@ramu/shared/autonomyActivity'
import type { ShipActivity } from '@ramu/shared/types/ship'
import { GitPullRequest, Sparkles } from '../icons'
import { ago, useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { canUndo, doneForYouItems, markUndone, undoIsDestructive, type DoneForYouItem } from '../runtime/doneForYou'
import { Section } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { Button, Divider, T, tap, iconRowDivider } from './ui'

type HostActivity = { host: string; ship: ShipActivity[]; autonomy: AutonomyActivityEntry[] }

/**
 * On Needs you, under what waits: what Ship and agents did without asking on the hosts shown, newest first, each with
 * Undo while it can still be undone. Undo shows at once and comes back with the host's reason if it refuses; anything
 * that deletes or pushes asks first. Hosts this phone may only view list nothing, since it could not undo there.
 */
export function DoneForYou({ host }: { host: string | null }) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const hosts = store.computers
    .filter((pc) => (!host || pc.id === host) && pc.access !== 'viewer' && store.isOnline(pc.id))
    .map((pc) => pc.id)
  const hostKey = hosts.join(',')
  const [read, setRead] = useState<Record<string, HostActivity>>({})
  // An undo shown before its host answered, kept over a reload that lands in between.
  const [undone, setUndone] = useState<Record<string, number>>({})
  const load = useCallback((id: string) => {
    const live = runtime.current
    void Promise.all([
      live.invoke(id, 'ship.activity').catch((): ShipActivity[] => []),
      live.invoke(id, 'autonomy.activity').catch((): AutonomyActivityEntry[] => []),
    ]).then(([ship, autonomy]) => setRead((current) => ({ ...current, [id]: { host: id, ship, autonomy } })))
  }, [])
  useEffect(() => {
    if (!hostKey) return
    const ids = hostKey.split(',')
    ids.forEach(load)
    const offs = ids.map((id) =>
      runtime.current.subscribe(id, (...[channel]) => {
        if (channel === 'workspace:changed' || channel === 'autonomy:changed') load(id)
      }),
    )
    return () => offs.forEach((off) => off())
  }, [hostKey, load])
  const items = Object.entries(undone).reduce(
    (list, [key, at]) => markUndone(list, key, at),
    doneForYouItems(hosts.flatMap((id) => (read[id] ? [read[id]] : []))),
  )
  if (!items.length) return null
  const multi = store.computers.length > 1
  const hostName = (id: string) => (multi ? store.computers.find((pc) => pc.id === id)?.name : undefined)

  const run = (item: DoneForYouItem) => {
    tap()
    setUndone((current) => ({ ...current, [item.key]: Date.now() }))
    const call =
      item.kind === 'ship'
        ? store.invoke(item.host, 'ship.undo', item.entry.id)
        : store.invoke(item.host, 'autonomy.undo', item.entry.id)
    void call.then(
      () => load(item.host),
      (reason: unknown) => {
        setUndone(({ [item.key]: _rolledBack, ...rest }) => rest)
        showError(reason instanceof Error ? reason.message : String(reason), { again: true })
      },
    )
  }
  const undo = (item: DoneForYouItem) => {
    if (!undoIsDestructive(item)) return run(item)
    const copy =
      item.kind === 'ship'
        ? shipUndoText(item.entry, say)
        : {
            title: say('Undo this?'),
            body: say('Ramu deletes what the agent made: {0}', { 0: autonomyTitle(item.entry, say) }),
            confirm: say('Undo'),
          }
    Alert.alert(copy.title, copy.body, [
      { text: say('Cancel'), style: 'cancel' },
      { text: copy.confirm, style: 'destructive', onPress: () => run(item) },
    ])
  }

  return (
    // No count beside the heading: the tab's badge counts only what waits on you.
    <Section title={say('Done for you')}>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l, paddingBottom: space.s }}>
        {say('What Ship and agents did without asking, which you can undo while nothing came after it.')}
      </T>
      <View>
        {items.map((item, index) => (
          <View key={item.key}>
            {index ? <Divider {...DONE_ROW_DIVIDER} /> : null}
            <DoneRow item={item} host={hostName(item.host)} onUndo={() => undo(item)} />
          </View>
        ))}
      </View>
    </Section>
  )
}

const autonomyTitle = (entry: AutonomyActivityEntry, say: ReturnType<typeof useSay>) => {
  const label = say(AUTONOMY_POLICY.find((group) => group.id === entry.group)?.label ?? entry.tool)
  return entry.summary ? `${label}: ${entry.summary}` : label
}

/** Past the row's 18pt mark. */
const DONE_ROW_DIVIDER = iconRowDivider(18)

function DoneRow({ item, host, onUndo }: { item: DoneForYouItem; host: string | undefined; onUndo: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const openThread = useOpenThread()
  const ship = item.kind === 'ship' ? shipActivityText(item.entry, say) : null
  const title = ship ? ship.title : autonomyTitle(item.entry as AutonomyActivityEntry, say)
  const thread =
    item.kind === 'ship'
      ? item.entry.title
      : store.chats.find((chat) => chat.computerId === item.host && chat.taskId === item.entry.taskId)?.title
  const detail = [ship?.detail ?? (item.entry.undoneAt ? say('Undone') : ''), thread, host].filter(Boolean).join(' · ')
  const Mark = item.kind === 'ship' ? GitPullRequest : Sparkles
  const done = !!item.entry.undoneAt
  const open = () => openThread(store.resolveChat(item.host, item.entry.taskId))
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingRight: space.l }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, detail].filter(Boolean).join(', ')}
        accessibilityHint={say('Opens the thread')}
        onPress={open}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          minHeight: 56,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          paddingLeft: space.l,
          paddingVertical: space.s,
          backgroundColor: pressed ? c.pressed : 'transparent',
        })}
      >
        <Mark size={18} color={done ? c.text3 : c.text2} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={font.cardTitle} weight="500" numberOfLines={2} tone={done ? 'text2' : 'text'}>
            {title}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {[detail, ago(item.at)].filter(Boolean).join(' · ')}
          </T>
        </View>
      </Pressable>
      {canUndo(item) ? (
        <Button
          kind="secondary"
          size="sm"
          title={say('Undo')}
          accessibilityLabel={say('Undo: {0}', { 0: title })}
          onPress={onUndo}
        />
      ) : null}
    </View>
  )
}
