import { useCallback, useEffect, useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { LIVE_HEALTH_LABEL, deployLines, liveCardLines, liveHealth } from '@ramu/shared/liveCard'
import type { LiveCard } from '@ramu/shared/types/deploy'
import { Ellipsis, ExternalLink, Folder, Plus, Rocket } from '../icons'
import { useSay } from '../i18n'
import { liveActionCall, liveActions, liveCardEntries, liveDown, type LiveAction } from '../runtime/liveCards'
import { LIVE_SETTING_TITLE, addableProjects, liveSettings, type LiveSetting } from '../runtime/liveSetup'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, radius, space, useTheme } from '../theme'
import { LIVE_SETTING_ICON, LiveAddressPanel, LiveSettingPanel } from './LiveSetup'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useOpenThread } from './paneContext'
import { Button, IconButton, Sheet, T, Toggle, tap } from './ui'

const time = (at: number) => new Date(at).toLocaleString()
const openUrl = (url: string) => void Linking.openURL(url).catch(showError)

/**
 * A project's Live card on the phone, the same facts the desktop draws: whether its live app answers, the incident Ramu
 * is looking into with Open and Fix it, the latest deploy's checks with Open, the last production deploy and the app on
 * the host's computer. Its menu holds the switches and, one level down, the live address with its uptime, Run on this
 * computer and the production database.
 */
export function LiveCardView({ host, card, onChanged }: { host: string; card: LiveCard; onChanged: () => void }) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const openThread = useOpenThread()
  const [menu, setMenu] = useState(false)
  // A setting open one level down inside the menu: a second sheet would not appear on iOS while the first closes.
  const [setting, setSetting] = useState<LiveSetting | null>(null)
  const [busy, setBusy] = useState(false)
  const closeMenu = () => {
    setMenu(false)
    // What a setting changed shows on the card once the sheet is gone.
    if (setting) onChanged()
    setSetting(null)
  }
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
      }}
    >
      {/* A straight bar inside the card's leading edge: a border would bend round its corners. */}
      {health === 'down' ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, top: radius.m, bottom: radius.m, width: 2, backgroundColor: c.bad }}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Rocket size={16} color={tone} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={font.cardTitle} weight="600" numberOfLines={1}>
            {`${card.projectName} · `}
            <T size={font.cardTitle} weight="600" style={{ color: tone }}>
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
          <IconButton
            icon={Ellipsis}
            label={say('Live app settings')}
            size={32}
            onPress={() => {
              tap()
              setMenu(true)
            }}
          />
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
      <Sheet
        open={menu}
        onClose={closeMenu}
        title={setting ? say(LIVE_SETTING_TITLE[setting]) : card.projectName}
        onBack={setting ? () => setSetting(null) : undefined}
      >
        {setting ? (
          <LiveSettingPanel host={host} projectId={card.projectId} setting={setting} />
        ) : (
          <>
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
            <SheetGroup title={say('Set up')}>
              {liveSettings(card).map((key) => (
                <SheetOption
                  key={key}
                  icon={LIVE_SETTING_ICON[key]}
                  title={say(LIVE_SETTING_TITLE[key])}
                  onPress={() => setSetting(key)}
                />
              ))}
            </SheetGroup>
          </>
        )}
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
  // The store is a new object at every change (several a second while a thread works); keyed on it, this read ran again
  // each time. Its `invoke` keeps one identity.
  const { invoke } = store
  const load = useCallback(() => {
    for (const id of key ? key.split('\n') : [])
      void invoke(id, 'deploy.cards')
        .then((list) => setCards((current) => ({ ...current, [id]: list })))
        .catch(() => {})
  }, [key, invoke])
  useEffect(() => load(), [load])
  const entries = liveCardEntries(cards, host).filter((entry) => !key || key.split('\n').includes(entry.host))
  // Only a host whose cards were read takes a new address, so a project never shows twice.
  const read = hosts.filter((id) => cards[id] !== undefined)
  return { entries, load, addable: addableProjects(store.projects, entries, read) }
}

/**
 * Work's live apps on the phone: one card per project with something live, a down app first. **Add a live address**
 * gives one to a project that has none yet.
 */
export function WorkLive({ host }: { host: string | null }) {
  const say = useSay()
  const { entries, load, addable } = useLiveCards(host)
  const [adding, setAdding] = useState(false)
  const [project, setProject] = useState<(typeof addable)[number] | null>(null)
  if (!entries.length) return null
  const close = () => {
    setAdding(false)
    if (project) load()
    setProject(null)
  }
  return (
    <View style={{ gap: space.s, paddingTop: space.m }} accessibilityLabel={say('Live apps')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.l, paddingRight: space.s }}>
        <T size={font.caption} weight="600" tone="text2" style={{ flex: 1 }}>
          {say('Live apps')}
        </T>
        {addable.length ? (
          <IconButton
            icon={Plus}
            size={32}
            label={say('Add a live address')}
            onPress={() => {
              tap()
              setAdding(true)
            }}
          />
        ) : null}
      </View>
      {entries.map(({ host: id, card }) => (
        <LiveCardView key={`${id}:${card.projectId}`} host={id} card={card} onChanged={load} />
      ))}
      <Sheet
        open={adding}
        onClose={close}
        title={project ? say('Live address · {0}', { 0: project.name }) : say('Add a live address')}
        onBack={project ? () => setProject(null) : undefined}
      >
        {project ? (
          <LiveAddressPanel host={project.host} projectId={project.projectId} />
        ) : (
          <SheetGroup>
            {addable.map((entry) => (
              <SheetOption
                key={`${entry.host}:${entry.projectId}`}
                icon={Folder}
                title={entry.name}
                onPress={() => setProject(entry)}
              />
            ))}
          </SheetGroup>
        )}
      </Sheet>
    </View>
  )
}

/** The card as a thread shows it: what the agent read, then read again from the host while it is on screen. */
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
