import { useCallback, useEffect, useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { LIVE_HEALTH_LABEL, deployLines, liveCardLines, liveHealth } from '@ramu/shared/liveCard'
import type { LiveCard } from '@ramu/shared/types/deploy'
import { Ellipsis, ExternalLink, Rocket } from '../icons'
import { useSay } from '../i18n'
import { liveActionCall, liveActions, liveCardEntries, liveDown, type LiveAction } from '../runtime/liveCards'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, radius, space, useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Button, Sheet, T, Toggle, tap } from './ui'

const time = (at: number) => new Date(at).toLocaleString()
const openUrl = (url: string) => void Linking.openURL(url).catch(showError)

/**
 * A project's Live card on the phone, the same facts the desktop draws: whether its live app answers, the incident Ramu
 * is looking into with Open and Fix it, the latest deploy's checks with Open, the last production deploy and the app on
 * the host's computer. Its menu holds the switches; addresses and the database are set on a computer.
 */
export function LiveCardView({ host, card, onChanged }: { host: string; card: LiveCard; onChanged: () => void }) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const openThread = useOpenThread()
  const [menu, setMenu] = useState(false)
  const [busy, setBusy] = useState(false)
  const health = liveHealth(card)
  const incident = card.uptime.incident
  const writable = store.isOnline(host) && store.computers.find((computer) => computer.id === host)?.access !== 'viewer'
  const act = (call: [string, ...unknown[]]) => {
    if (!writable || busy) return
    setBusy(true)
    const [method, ...args] = call
    // The card's actions are a closed list of host calls (`liveActionCall`), each with its own arguments.
    const invoke = store.invoke as unknown as (id: string, name: string, ...rest: unknown[]) => Promise<unknown>
    void invoke(host, method, ...args)
      .then(onChanged)
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const run = (action: LiveAction) => {
    setMenu(false)
    act(liveActionCall(card, action.key))
  }
  const tone = health === 'down' ? c.bad : health === 'up' ? c.ok : c.text2
  return (
    <View
      accessibilityLabel={say('{0} live app', { 0: card.projectName })}
      style={{
        marginHorizontal: space.l,
        padding: space.m,
        gap: space.s,
        borderRadius: radius.m,
        backgroundColor: c.fill,
        borderLeftWidth: health === 'down' ? 2 : 0,
        borderLeftColor: c.bad,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Rocket size={16} color={tone} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T weight="600" numberOfLines={1}>
            {`${card.projectName} · `}
            <T weight="600" style={{ color: tone }}>
              {say(LIVE_HEALTH_LABEL[health])}
            </T>
          </T>
          {card.uptime.address ? (
            <Pressable accessibilityRole="link" hitSlop={6} onPress={() => openUrl(card.uptime.address!)}>
              <T size={font.caption} tone="accent" numberOfLines={1}>
                {card.uptime.address}
              </T>
            </Pressable>
          ) : null}
        </View>
        {writable ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={say('Live app settings')}
            hitSlop={10}
            onPress={() => {
              tap()
              setMenu(true)
            }}
            style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ellipsis size={18} color={c.text2} />
          </Pressable>
        ) : null}
      </View>
      {liveCardLines(card, say, time).map((line) => (
        <T key={line} size={font.caption} tone="text2">
          {line}
        </T>
      ))}
      {deployLines(card, say).map((check) => (
        <View key={check.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <T size={font.caption} tone={check.failed ? 'bad' : 'text2'} style={{ flex: 1 }} numberOfLines={1}>
            {check.text}
          </T>
          {check.url ? (
            <Button
              title={say('Open')}
              accessibilityLabel={say('Open {0}', { 0: check.text })}
              icon={ExternalLink}
              kind="ghost"
              onPress={() => openUrl(check.url!)}
            />
          ) : null}
        </View>
      ))}
      {liveDown(card) && incident ? (
        // Siblings of the card's text, each its own touch target.
        <View style={{ flexDirection: 'row', gap: space.s, flexWrap: 'wrap' }}>
          <Button
            title={say('Open')}
            kind="secondary"
            onPress={() => openThread(store.resolveChat(host, incident.taskId))}
          />
          {writable ? (
            <Button
              title={incident.fixAskedAt !== null ? say('Asked to fix it') : say('Fix it')}
              disabled={busy || incident.fixAskedAt !== null}
              onPress={() => act(['deploy.fixIncident', card.projectId])}
            />
          ) : null}
        </View>
      ) : null}
      <Sheet open={menu} onClose={() => setMenu(false)} title={card.projectName}>
        <SheetGroup>
          {liveActions(card, say).map((action) =>
            'on' in action ? (
              <SheetOption
                key={action.key}
                title={action.label}
                disabled={busy}
                trailing={
                  <Toggle accessibilityLabel={action.label} value={action.on} onValueChange={() => run(action)} />
                }
                onPress={() => run(action)}
              />
            ) : (
              <SheetOption key={action.key} title={action.label} disabled={busy} onPress={() => run(action)} />
            ),
          )}
        </SheetGroup>
      </Sheet>
    </View>
  )
}

/** Each connected host's Live cards, read from the host; `host` narrows them to one. */
function useLiveCards(host: string | null) {
  const store = useStore()
  const hosts = store.computers
    .filter(
      (computer) => (!host || computer.id === host) && store.isOnline(computer.id) && computer.access !== 'viewer',
    )
    .map((computer) => computer.id)
  const key = hosts.join('\n')
  const [cards, setCards] = useState<Record<string, LiveCard[]>>({})
  const load = useCallback(() => {
    for (const id of key ? key.split('\n') : [])
      void store
        .invoke(id, 'deploy.cards')
        .then((list) => setCards((current) => ({ ...current, [id]: list })))
        .catch(() => {})
  }, [key, store])
  useEffect(() => load(), [load])
  return { entries: liveCardEntries(cards, host).filter((entry) => !key || key.split('\n').includes(entry.host)), load }
}

/** Work's live apps on the phone: one card per project with something live, a down app first. */
export function WorkLive({ host }: { host: string | null }) {
  const say = useSay()
  const { entries, load } = useLiveCards(host)
  if (!entries.length) return null
  return (
    <View style={{ gap: space.s, paddingTop: space.m }} accessibilityLabel={say('Live apps')}>
      <T size={font.caption} weight="600" tone="text2" style={{ paddingHorizontal: space.l }}>
        {say('Live apps')}
      </T>
      {entries.map(({ host: id, card }) => (
        <LiveCardView key={`${id}:${card.projectId}`} host={id} card={card} onChanged={load} />
      ))}
    </View>
  )
}

/** The card as Ramu's chat shows it: what the agent read, then read again from the host while it is on screen. */
export function LiveChatCard({ host, card }: { host: string; card: LiveCard }) {
  const store = useStore()
  const [current, setCurrent] = useState(card)
  const load = useCallback(() => {
    void store
      .invoke(host, 'deploy.card', card.projectId)
      .then(setCurrent)
      .catch(() => {})
  }, [store, host, card.projectId])
  // An offline host keeps the card the agent read.
  useEffect(() => load(), [load])
  return (
    <View style={{ marginHorizontal: -space.l, marginVertical: space.s }}>
      <LiveCardView host={host} card={current} onChanged={load} />
    </View>
  )
}
