import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import type { ListedHostInfo } from '@ramu/shared/account'
import { linkDirection, unlinkDirection, type LinkProgress } from '@ramu/shared/hostLinkFlow'
import {
  agentSenders,
  directionNote,
  hostRowLabel,
  isNeedsUpdateError,
  linkedHostRows,
  plainLinkError,
  type HostDirectionState,
  type LinkedHostRow,
  type LinkTarget,
  type PeerLinkSnapshot,
} from '@ramu/shared/hostLinks'
import type { AgentHostSummary, NetworkStatus } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { peerHost, useLinkTransport } from '../runtime/hostLinking'
import { useStore } from '../runtime/store'
import type { Computer } from '../runtime/types'
import { useHostChanges } from '../runtime/useHostChanges'
import { font, space } from '../theme'
import { CutText } from './CutText'
import { AskActions } from './RequestCard'
import { Hint, ToggleRow } from './SettingRows'
import { Button, Card, Divider, Pill, SectionLabel, T } from './ui'

const LINK_EVENTS = ['agentHosts:changed', 'devices:changed', 'device:permissions', 'pairing:joined']

/**
 * Which hosts can start threads on `host` and which it can start them on: one card per other host, with one state and
 * a switch for each direction. The same rules and words as Linked hosts on the desktop.
 */
export function LinkedHosts({
  host,
  status,
  onChanged,
}: {
  host: Computer
  status: NetworkStatus
  /** Reads the host's devices again, which say who may start threads on it. */
  onChanged: () => Promise<void>
}) {
  const say = useSay()
  const { computers } = useStore()
  const transport = useLinkTransport()
  const [hosts, setHosts] = useState<AgentHostSummary[] | null>(null)
  const [hostsError, setHostsError] = useState<unknown>(null)
  const [loaded, setLoaded] = useState(false)
  const [listed, setListed] = useState<ListedHostInfo[]>([])
  const [peers, setPeers] = useState<Record<string, PeerLinkSnapshot>>({})
  const peerKey = computers
    .filter((computer) => computer.id !== host.id && computer.status === 'online')
    .map((computer) => computer.id)
    .join('\n')
  // Only the newest read counts, so a slow one never brings back a link that was just turned off.
  const reads = useRef(0)
  const refresh = useCallback(async () => {
    const read = ++reads.current
    const current = () => read === reads.current
    await transport.call<AgentHostSummary[]>(host.id, 'network.agentHosts').then(
      (next) => {
        if (!current()) return
        setHosts(next)
        setHostsError(null)
      },
      (cause: unknown) => {
        if (!current()) return
        setHosts(null)
        setHostsError(cause)
      },
    )
    if (current()) setLoaded(true)
    const entries = await Promise.all(
      (peerKey ? peerKey.split('\n') : []).map(async (id): Promise<[string, PeerLinkSnapshot]> => {
        const [links, devices] = await Promise.all([
          transport.call<AgentHostSummary[]>(id, 'network.agentHosts').then(
            (outgoing) => ({ outgoing }),
            (outgoingError: unknown) => ({ outgoing: null, outgoingError }),
          ),
          transport.call<NetworkStatus>(id, 'network.status').then(
            (next) => next.devices,
            () => null,
          ),
        ])
        return [id, { ...links, devices }]
      }),
    )
    if (current()) setPeers(Object.fromEntries(entries))
  }, [transport, host.id, peerKey])
  useEffect(() => void refresh(), [refresh])
  useHostChanges([host.id, ...(peerKey ? peerKey.split('\n') : [])], LINK_EVENTS, () => void refresh())
  useEffect(() => {
    let live = true
    void transport.call<ListedHostInfo[]>(host.id, 'account.hosts').then(
      (next) => live && setListed(next),
      () => {},
    )
    return () => {
      live = false
    }
  }, [transport, host.id])
  if (!loaded) return null
  const outdated = !!hostsError && isNeedsUpdateError(hostsError)
  const rows = outdated
    ? []
    : linkedHostRows({
        viewedHost: peerHost(host),
        computers: computers.map(peerHost),
        hosts,
        hostsError,
        listed,
        incoming: agentSenders(status.devices),
        permissionRequests: status.permissionRequests,
        peers,
      })
  const changed = async () => {
    await Promise.all([refresh(), onChanged()])
  }
  return (
    <>
      <SectionLabel>{say('Linked hosts')}</SectionLabel>
      {outdated ? (
        <Hint>
          {say('{0} runs an older Ramu. Update Ramu on {0} to view or change its linked hosts from here.', {
            0: host.name,
          })}
        </Hint>
      ) : !rows.length ? (
        <Hint>
          {say(
            'No other hosts yet. Add one to this phone, or sign in to your Ramu account on both, then link it here.',
          )}
        </Hint>
      ) : (
        <View style={{ gap: space.m }}>
          {rows.map((row) => (
            <HostLinkCard key={row.key} row={row} host={host} onChanged={changed} />
          ))}
        </View>
      )}
      {rows.length ? (
        <Hint>
          {say(
            'Choose which hosts can start threads on each other. Outside Full access each start asks you first, and threads never get more access than the receiving host allows.',
          )}
        </Hint>
      ) : null}
    </>
  )
}

/** One other host: its name, its one state, and a switch for each direction. */
function HostLinkCard({
  row,
  host,
  onChanged,
}: {
  row: LinkedHostRow
  host: Computer
  onChanged: () => Promise<void>
}) {
  const say = useSay()
  const viewed = peerHost(host)
  const peer = row.target.computer
  const reached = peer && row.reachability === 'online' ? peer.id : undefined
  return (
    <Card style={{ marginHorizontal: space.l }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.l,
          paddingVertical: space.m,
        }}
      >
        <CutText weight="600" fill>
          {row.name}
        </CutText>
        <Pill tone={row.state === 'linked' ? 'ok' : row.state === 'needs-update' ? 'need' : 'text2'} shrink={false}>
          {say(hostRowLabel(row))}
        </Pill>
      </View>
      <Divider inset={space.l} />
      <DirectionRow
        title={say('Agents on {0} can start threads on {1}', { 0: host.name, 1: row.name })}
        direction={row.outgoing}
        names={{ host: row.name, viewed: host.name, receiver: row.name }}
        link={{ from: viewed, to: row.target }}
        unlink={{ viewed: 'from', from: host.id, to: reached, link: row.outgoing.link }}
        onChanged={onChanged}
      />
      <Divider inset={space.l} />
      <DirectionRow
        title={say('Agents on {0} can start threads on {1}', { 0: row.name, 1: host.name })}
        direction={row.incoming}
        names={{ host: row.name, viewed: host.name, receiver: host.name }}
        link={peer ? { from: { id: peer.id, name: row.name }, to: { name: host.name, computer: viewed } } : null}
        unlink={{
          viewed: 'to',
          from: reached,
          to: host.id,
          link: row.incoming.link,
          devices: row.incoming.devices,
        }}
        onChanged={onChanged}
      />
    </Card>
  )
}

function DirectionRow({
  title,
  direction,
  names,
  link,
  unlink,
  onChanged,
}: {
  title: string
  direction: HostDirectionState
  names: { host: string; viewed: string; receiver: string }
  link: { from: { id: string; name: string }; to: LinkTarget } | null
  unlink: Omit<Parameters<typeof unlinkDirection>[0], 'transport'>
  onChanged: () => Promise<void>
}) {
  const say = useSay()
  const transport = useLinkTransport()
  const [progress, setProgress] = useState<LinkProgress | 'unlinking' | null>(null)
  const [code, setCode] = useState('')
  const [failure, setFailure] = useState<{ text: string; next: boolean } | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const run = (next: boolean) => {
    if (next && !link) return
    const controller = new AbortController()
    abort.current = controller
    setFailure(null)
    setProgress(next ? 'linking' : 'unlinking')
    const work = next
      ? linkDirection({
          transport,
          ...link!,
          onProgress: (step, shown) => {
            setProgress(step)
            if (shown) setCode(shown)
          },
          signal: controller.signal,
        })
      : unlinkDirection({ transport, ...unlink })
    void work
      .then(onChanged, (cause: unknown) => {
        if (controller.signal.aborted) return
        const { text, values } = plainLinkError(cause, names.host, names.viewed)
        setFailure({ text: say(text, values), next })
      })
      .finally(() => setProgress(null))
  }
  const toggle = (next: boolean) => {
    const threads = direction.activeThreads
    if (next || !threads) return run(next)
    Alert.alert(
      say('Turn off link with {0}?', { 0: names.host }),
      threads === 1
        ? say(
            '1 running thread depends on this link. Turning it off stops its sending host from following it; the thread keeps running where it started.',
          )
        : say(
            '{0} running threads depend on this link. Turning it off stops their sending host from following them; they keep running where they started.',
            { 0: String(threads) },
          ),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Turn off'), style: 'destructive', onPress: () => run(false) },
      ],
    )
  }
  const why = directionNote(direction, names)
  const note =
    progress === 'approve'
      ? say('Allow it on {name}, or on a device paired with it, when it shows {code}', { name: names.receiver, code })
      : progress === 'unlinking'
        ? say('Turning off…')
        : progress
          ? say('Linking…')
          : direction.pendingRequests.length
            ? say('Asked to be allowed. Answer it on {0}.', { 0: names.viewed })
            : why && !failure
              ? say(why.text, why.values)
              : undefined
  return (
    <>
      <ToggleRow
        title={title}
        help={note}
        // On while it links, so the switch answers the tap; it goes back if linking fails.
        value={progress ? progress !== 'unlinking' : direction.linked}
        disabled={!direction.canToggle || !!progress || direction.pendingRequests.length > 0}
        onChange={toggle}
      />
      {failure ? (
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.m, gap: space.s }}>
          <T size={font.caption} tone="bad" accessibilityRole="alert">
            {failure.text}
          </T>
          <AskActions start>
            <Button kind="secondary" title={say('Try again')} onPress={() => run(failure.next)} />
          </AskActions>
        </View>
      ) : null}
    </>
  )
}
