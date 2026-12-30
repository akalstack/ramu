import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { ADMINISTER_BLOCK_NOTE, ADMINISTER_REFUSAL, type AdministerBlock } from '@ramu/shared/devicePermissions'
import { Lock } from '../icons'
import { useSay } from '../i18n'
import { canWriteHost } from '../runtime/viewerAccess'
import { useStore } from '../runtime/store'
import { readCustomizeHost, saveCustomizeHost } from '../storage'
import { space } from '../theme'
import { Header, PageScrollView, Screen, LargeTitle, useScrolledUnderBar } from '../components/Screen'
import { useHostChoice } from '../components/SettingsChrome'
import { Notice, Segmented } from '../components/ui'
import { PermissionNeeded } from '../components/DevicePermissions'
import { PluginBrowse, type CustomizeAsk } from '../components/PluginBrowse'
import { HostUnreachable } from '../components/HostUnreachable'
import { ConnectorSettings } from '../components/ConnectorSettings'
import { McpServers } from '../components/McpServers'
import { ManagedSkills } from '../components/ManagedSkills'
import { AskedChanges } from '../components/AskedChanges'
import { EveryHostCustomize } from '../components/EveryHostCustomize'
import { AgentSetupSettings } from '../components/AgentSetupSettings'

type Part = 'browse' | 'connectors' | 'mcp' | 'skills'
/** What is remembered in place of a host while every host is listed. */
const EVERY_HOST = 'every'
const KIND = { browse: 'plugin', connectors: 'connector', mcp: 'mcp', skills: 'skill' } as const
const PARTS: readonly Part[] = ['browse', 'connectors', 'mcp', 'skills']

/** Whether the host lets this device change connections and plugins, and why not; null until it has answered. */
function useMayAdminister(hostId: string, permitted: boolean) {
  const store = useStore()
  const online = store.isOnline(hostId)
  const [answer, setAnswer] = useState<{ hostId: string; may: boolean; block?: AdministerBlock } | null>(null)
  const latest = useRef(store)
  latest.current = store
  useEffect(() => {
    if (!online) return
    void latest.current.invoke(hostId, 'mcpConnectors.status').then(
      (status) => setAnswer({ hostId, may: status.canAdminister, block: status.administerBlock }),
      () => {},
    )
  }, [hostId, online, permitted])
  return online && answer?.hostId === hostId ? answer : null
}

/**
 * Customize, from More: what agents on the chosen host can use beyond the prompt, as the desktop's Customize rail
 * section. Browse (plugins and the catalogue to add from), Connectors (services built into Ramu), MCP servers and
 * Skills. `?section=` opens one part, so older Settings links to Connectors or Skills land on it. The host is this
 * screen's own: the one a link's `?host=` names, else the one last chosen here, or every host in one list; the browsing
 * host stays as it is.
 */
export default function CustomizeScreen() {
  const say = useSay()
  const edge = useScrolledUnderBar()
  const { mayUse, computers, isOnline } = useStore()
  const params = useLocalSearchParams<{ section?: string; host?: string }>()
  const { section } = params

  const [part, setPart] = useState<Part>(() => (PARTS.includes(section as Part) ? (section as Part) : 'browse'))
  // What Browse sent the person to another part for; answered once.
  const [ask, setAsk] = useState<CustomizeAsk | null>(null)
  const [kept] = useState(readCustomizeHost)
  const [listsAll, setListsAll] = useState(!params.host && kept === EVERY_HOST)
  const {
    host: selected,
    several,
    choose,
    subtitle,
    sheet,
  } = useHostChoice(
    params.host ?? kept,
    (host) => {
      saveCustomizeHost(host)
      setListsAll(false)
      setAsk(null)
    },
    {
      on: listsAll,
      choose: () => {
        saveCustomizeHost(EVERY_HOST)
        setListsAll(true)
        setAsk(null)
      },
    },
  )
  const every = several && listsAll
  const computer = computers.find((entry) => entry.id === selected)
  // Without the host's Change settings permission the skills read only, with a request instead of saves it would refuse.
  const locked = !mayUse(selected, 'settings')
  const administer = useMayAdminister(selected, !locked)
  const canAdminister = administer?.may ?? null
  // Said once, above the lists it applies to: every part but Skills, whose own changes need only the permission.
  const refused = !every && isOnline(selected) && computer?.access !== 'viewer' && locked
  // Every part is the host's own, so a host that is down leaves one notice and the other hosts to choose.
  const down = !every && !!computer && !isOnline(selected) && computer.status !== 'connecting'
  const asked = ask?.section === part ? ask : null
  const taken = () => setAsk(null)
  return (
    <Screen>
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Customize')} subtitle={subtitle} />
      <PageScrollView
        ref={edge.ref}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        keyboardShouldPersistTaps="handled"
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Customize')}</LargeTitle>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          <Segmented
            value={part}
            onChange={(next) => {
              taken()
              setPart(next)
            }}
            options={[
              { key: 'browse', label: say('Browse') },
              { key: 'connectors', label: say('Connectors') },
              { key: 'mcp', label: say('MCP servers') },
              { key: 'skills', label: say('Skills') },
            ]}
          />
        </View>
        {down ? (
          <HostUnreachable
            hostId={selected}
            message={say("{0} is not reachable, so Customize can't be shown.", { 0: computer.name })}
            onChoose={choose}
          />
        ) : null}
        {refused ? (
          <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
            <PermissionNeeded computerId={selected} permission="settings" />
          </View>
        ) : !every && canAdminister === false && part !== 'skills' ? (
          <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
            <Notice icon={Lock}>
              {say(administer?.block ? ADMINISTER_BLOCK_NOTE[administer.block] : ADMINISTER_REFUSAL)}
            </Notice>
          </View>
        ) : null}
        {every ? (
          <EveryHostCustomize
            key={part}
            kind={KIND[part]}
            onOpenHost={(host, next) => {
              edge.toTop()
              choose(host)
              if (next && part !== 'browse')
                setAsk(
                  'open' in next
                    ? { section: part, open: next.open }
                    : { section: part === 'skills' ? 'mcp' : part, add: next.add },
                )
            }}
          />
        ) : !down ? (
          <AskedChanges
            key={`Asked:${selected}:${part}`}
            hostId={selected}
            kind={KIND[part]}
            locked={locked || (canAdminister !== true && part !== 'skills')}
          />
        ) : null}
        {!down && !every && part === 'browse' ? (
          <PluginBrowse
            key={`Browse:${selected}`}
            hostId={selected}
            canAdminister={canAdminister === true}
            canWriteSkills={!locked && canWriteHost(computer)}
            onOpen={(next) => {
              // The part it opens starts at its top, not as far down as Browse was.
              edge.toTop()
              setAsk(next)
              setPart(next.section)
            }}
          />
        ) : null}
        {!down && !every && part === 'connectors' ? (
          <ConnectorSettings key={`ConnectorSettings:${selected}`} hostId={selected} ask={asked} onTaken={taken} />
        ) : null}
        {!down && !every && part === 'mcp' ? (
          <McpServers
            key={`McpServers:${selected}`}
            hostId={selected}
            ask={asked}
            onTaken={taken}
            onOpenConnector={(id) => {
              edge.toTop()
              setAsk({ section: 'connectors', open: id })
              setPart('connectors')
            }}
          />
        ) : null}
        {!down && !every && part === 'skills' ? (
          <>
            <ManagedSkills
              key={`ManagedSkills:${selected}`}
              hostId={selected}
              locked={locked}
              ask={asked}
              onTaken={taken}
            />
            <AgentSetupSettings key={`AgentSetup:skills:${selected}`} hostId={selected} />
          </>
        ) : null}
      </PageScrollView>
      {sheet}
    </Screen>
  )
}
