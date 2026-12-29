import { deviceRefusalText } from '@ramu/shared/deviceChanges'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountStatus, ListedHostInfo } from '@ramu/shared/account'
import {
  agentSenders,
  directionNote,
  hostRowLabel,
  isNeedsUpdateError,
  isPermissionError,
  linkedHostRows,
  plainLinkError,
  type HostDirectionState,
  type HostRowState,
  type KnownPeerHost,
  type LinkTarget,
  type LinkedHostRow,
  type PeerLinkSnapshot,
} from '@ramu/shared/hostLinks'
import type { AgentHostSummary, Computer, NetworkStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Pill, type Tone } from '@/components/tone'
import { Switch } from '@/components/ui/switch'
import { Dialog as ConfirmDialog } from '../../Menu'
import { notifyError } from '../../chat/Notifications'
import { ownHostId } from '../../hosts'
import { t } from '../../i18n'
import { errorText } from '../../lib/errors'
import { onHostChanges } from '../../workspace/hostChanges'
import type { LinkProgress } from '@ramu/shared/hostLinkFlow'
import { callHost, linkDirection, unlinkDirection } from '../../workspace/linkHost'
import { onHostEvent } from '../../workspace/workspace'
import { SETTINGS_CARD_LINE, SettingsCard, SettingsCardList, SettingsEmpty } from '../cards'
import { HostCeiling, HostReadsThreads, RequestAnswers, type PermissionInvoke } from '../DevicePermissions'
import { useSettingsEvents, useSettingsInvoke } from '../SettingsScope'
import { AccessSection } from './AccessSection'

const STATE_TONE: Record<HostRowState, Tone> = {
  linked: 'ok',
  'not-linked': 'neutral',
  offline: 'neutral',
  'needs-update': 'warn',
}

const HOST_LINK_EVENTS = ['agentHosts:changed', 'devices:changed', 'device:permissions', 'pairing:joined'] as const

type ConfirmOff = {
  name: string
  activeThreads: number
  run: () => void
}

/**
 * Hosts whose agents can start threads on each other: one card per host with one plain state (`Linked`, `Not linked`,
 * `Offline` or `Needs an update`) and two matching switches in plain words, one for each direction.
 */
export function LinkedHosts({
  viewedHost,
  computers,
  status,
  statusError,
  onStatus,
}: {
  viewedHost?: Computer
  computers: Computer[]
  status?: NetworkStatus
  statusError?: string | null
  onStatus?: (status: NetworkStatus) => void
}) {
  const settingsInvoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const local = computers.find((computer) => computer.local)
  const host: KnownPeerHost = viewedHost ??
    local ?? { id: ownHostId(), name: t('This host'), local: true, status: 'connected' }
  const isLocal = host.local !== false

  const [hosts, setHosts] = useState<AgentHostSummary[] | null>(null)
  const [hostsError, setHostsError] = useState<unknown>(null)
  const [loaded, setLoaded] = useState(false)
  const [listed, setListed] = useState<ListedHostInfo[]>([])
  const [peers, setPeers] = useState<Record<string, PeerLinkSnapshot>>({})
  const [confirmOff, setConfirmOff] = useState<ConfirmOff | null>(null)

  const connectedPeerIds = computers
    .filter((computer) => computer.id !== host.id && computer.status === 'connected')
    .map((computer) => computer.id)
  const peerKey = connectedPeerIds.join(',')

  // Only the newest read counts, so a slow one never brings back a link that was just turned off.
  const reads = useRef(0)
  const refresh = useCallback(async () => {
    const read = ++reads.current
    const current = () => read === reads.current
    await callHost<AgentHostSummary[]>(host.id, 'network.agentHosts').then(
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
      (peerKey ? peerKey.split(',') : []).map(async (id): Promise<[string, PeerLinkSnapshot]> => {
        const [links, devices] = await Promise.all([
          callHost<AgentHostSummary[]>(id, 'network.agentHosts').then(
            (outgoing) => ({ outgoing }),
            (outgoingError: unknown) => ({ outgoing: null, outgoingError }),
          ),
          callHost<NetworkStatus>(id, 'network.status').then(
            (next) => next.devices,
            () => null,
          ),
        ])
        return [id, { ...links, devices }]
      }),
    )
    if (current()) setPeers(Object.fromEntries(entries))
  }, [host.id, peerKey])
  const changed = async () => {
    const reading = refresh()
    if (onStatus) await callHost<NetworkStatus>(host.id, 'network.status').then(onStatus, () => {})
    await reading
  }

  useEffect(() => {
    setLoaded(false)
    setListed([])
    let alive = true
    void callHost<ListedHostInfo[]>(host.id, 'account.hosts').then(
      (next) => alive && setListed(next),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [host.id])
  useEffect(() => void refresh(), [refresh])

  // Stay current in place without reloads whenever links or permissions change on this host or a connected peer.
  useEffect(() => {
    const again = () => void refresh()
    window.addEventListener('focus', again)
    const offs: (() => void)[] = [onHostChanges(on, [...HOST_LINK_EVENTS], again)]
    for (const peerId of peerKey ? peerKey.split(',') : []) {
      for (const channel of HOST_LINK_EVENTS) offs.push(onHostEvent(peerId, channel, again))
    }
    return () => {
      window.removeEventListener('focus', again)
      for (const off of offs) off()
    }
  }, [on, peerKey, refresh])

  const change: PermissionInvoke = async (method, ...args) => {
    if (!onStatus) return
    try {
      onStatus(
        await (settingsInvoke as (method: string, ...args: unknown[]) => Promise<NetworkStatus>)(method, ...args),
      )
    } catch (error) {
      notifyError(errorText(error), t('Linked hosts'))
    }
  }

  const rows = loaded
    ? linkedHostRows({
        viewedHost: {
          id: host.id,
          ...(host.hostId ? { hostId: host.hostId } : {}),
          name: host.name,
          status: host.status,
          local: isLocal,
        },
        computers,
        hosts,
        hostsError: hostsError ?? statusError ?? undefined,
        listed,
        incoming: status ? agentSenders(status.devices) : null,
        permissionRequests: status?.permissionRequests,
        peers,
        canManage: isLocal || (!!status && !statusError),
      })
    : []

  const sectionNote =
    !isLocal && hostsError && isNeedsUpdateError(hostsError)
      ? t('{0} runs an older Ramu. Update Ramu on {0} to view or change its linked hosts from here.', { 0: host.name })
      : !isLocal && hostsError && isPermissionError(hostsError)
        ? t('Allow Change settings on {0} to manage its linked hosts from here.', { 0: host.name })
        : null

  return (
    <AccessSection
      title={t('Linked hosts')}
      help={t(
        'Choose which hosts can start threads on each other. Outside Full access each start asks you first, and threads never get more access than the receiving host allows.',
      )}
    >
      {sectionNote && <SettingsEmpty>{sectionNote}</SettingsEmpty>}
      {!sectionNote && loaded && !rows.length && (
        <SettingsEmpty>
          {t(
            'No other hosts yet. Add one under Hosts you use, or sign in to your Ramu account on both, then link it here.',
          )}
        </SettingsEmpty>
      )}
      {!sectionNote && rows.length > 0 && (
        <SettingsCardList>
          {rows.map((row) => (
            <HostLinkCard
              key={row.key}
              row={row}
              viewedHost={host}
              isLocal={isLocal}
              onRefresh={changed}
              change={onStatus && isLocal ? change : undefined}
              onConfirmOff={setConfirmOff}
            />
          ))}
        </SettingsCardList>
      )}
      {isLocal && status && <AccountAutoLink />}
      {confirmOff && (
        <ConfirmDialog
          danger
          title={t('Turn off link with {0}?', { 0: confirmOff.name })}
          confirmLabel={t('Turn off')}
          onCancel={() => setConfirmOff(null)}
          onConfirm={() => {
            const pending = confirmOff
            setConfirmOff(null)
            pending.run()
          }}
        >
          <p>
            {confirmOff.activeThreads === 1
              ? t(
                  '1 running thread depends on this link. Turning it off stops its sending host from following it; the thread keeps running where it started.',
                )
              : t(
                  '{0} running threads depend on this link. Turning it off stops their sending host from following them; they keep running where they started.',
                  { 0: confirmOff.activeThreads },
                )}
          </p>
        </ConfirmDialog>
      )}
    </AccessSection>
  )
}

interface DirectionWork {
  progress: LinkProgress | 'unlinking' | null
  code: string
  error: string | null
  retry: (() => void) | null
}

const IDLE_WORK: DirectionWork = { progress: null, code: '', error: null, retry: null }

/** Links or unlinks one direction from its switch: its progress, and a failure in words with the same step to retry. */
function useDirectionWork(hostName: string, viewedName: string, onDone: () => Promise<void>) {
  const [work, setWork] = useState<DirectionWork>(IDLE_WORK)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const failed = (cause: unknown, retry: () => void) => {
    const { text, values } = plainLinkError(cause, hostName, viewedName)
    setWork({ ...IDLE_WORK, error: t(text, values), retry })
  }
  const link = (from: { id: string; name: string }, to: LinkTarget) => {
    const controller = new AbortController()
    abort.current = controller
    setWork({ ...IDLE_WORK, progress: 'linking' })
    void linkDirection({
      from,
      to,
      onProgress: (progress, code) => setWork((current) => ({ ...current, progress, ...(code ? { code } : {}) })),
      signal: controller.signal,
    }).then(
      async () => {
        await onDone()
        setWork(IDLE_WORK)
      },
      (cause) => (controller.signal.aborted ? setWork(IDLE_WORK) : failed(cause, () => link(from, to))),
    )
  }
  const unlink = (options: Parameters<typeof unlinkDirection>[0]) => {
    setWork({ ...IDLE_WORK, progress: 'unlinking' })
    void unlinkDirection(options).then(
      async () => {
        await onDone()
        setWork(IDLE_WORK)
      },
      (cause) => failed(cause, () => unlink(options)),
    )
  }
  return { work, link, unlink, cancel: () => abort.current?.abort() }
}

/** One host card: name + one plain state pill, and two symmetric switches naming each direction in plain words. */
function HostLinkCard({
  row,
  viewedHost,
  isLocal,
  onRefresh,
  change,
  onConfirmOff,
}: {
  row: LinkedHostRow
  viewedHost: KnownPeerHost
  isLocal: boolean
  onRefresh: () => Promise<void>
  change?: PermissionInvoke
  onConfirmOff: (confirm: ConfirmOff) => void
}) {
  const peer = row.target.computer
  const reached = peer && row.reachability === 'online' ? peer.id : undefined
  const out = useDirectionWork(row.name, viewedHost.name, onRefresh)
  const back = useDirectionWork(row.name, viewedHost.name, onRefresh)

  const outLabel = isLocal
    ? t('Agents here can start threads on {0}', { 0: row.name })
    : t('Agents on {0} can start threads on {1}', { 0: viewedHost.name, 1: row.name })
  const inLabel = isLocal
    ? t('Agents on {0} can start threads here', { 0: row.name })
    : t('Agents on {0} can start threads on {1}', { 0: row.name, 1: viewedHost.name })

  const toggleOutgoing = (next: boolean) => {
    if (next) return out.link(viewedHost, row.target)
    const off = () => out.unlink({ viewed: 'from', from: viewedHost.id, to: reached, link: row.outgoing.link })
    if (row.outgoing.activeThreads)
      onConfirmOff({ name: row.name, activeThreads: row.outgoing.activeThreads, run: off })
    else off()
  }
  const toggleIncoming = (next: boolean) => {
    if (next) {
      if (row.incoming.resume && change) {
        void change('network.setDevicePermission', row.incoming.resume, 'agents', 'allowed').then(onRefresh)
        return
      }
      if (peer) back.link({ id: peer.id, name: row.name }, { name: viewedHost.name, computer: viewedHost })
      return
    }
    const off = () =>
      back.unlink({
        viewed: 'to',
        from: reached,
        to: viewedHost.id,
        link: row.incoming.link,
        devices: row.incoming.devices,
      })
    if (row.incoming.activeThreads)
      onConfirmOff({ name: row.name, activeThreads: row.incoming.activeThreads, run: off })
    else off()
  }

  const note = (work: DirectionWork, direction: HostDirectionState, target: string) => {
    if (work.error) return null
    if (work.progress === 'linking') return t('Linking…')
    if (work.progress === 'unlinking') return t('Turning off…')
    if (work.progress === 'waiting') return t('Waiting for {0} to allow it there', { 0: target })
    if (work.progress === 'approve')
      return t('Allow it on {name}, or on a device paired with it, when it shows {code}', {
        name: target,
        code: work.code,
      })
    const why = directionNote(direction, { host: row.name, viewed: viewedHost.name, receiver: target })
    return why && t(why.text, why.values)
  }

  return (
    <SettingsCard title={row.name} badges={<Pill tone={STATE_TONE[row.state]}>{t(hostRowLabel(row))}</Pill>}>
      <DirectionRow
        label={outLabel}
        note={note(out.work, row.outgoing, row.name)}
        direction={row.outgoing}
        work={out.work}
        onCancel={out.cancel}
        onChange={toggleOutgoing}
      />
      <DirectionRow
        label={inLabel}
        note={note(back.work, row.incoming, viewedHost.name)}
        direction={row.incoming}
        work={back.work}
        onCancel={back.cancel}
        onChange={toggleIncoming}
      />
      {row.incoming.devices.map(
        (device) =>
          device.refused && (
            <p key={device.id} className="m-0 text-caption text-need">
              {t(deviceRefusalText(device.refused), { 0: row.name })}
            </p>
          ),
      )}
      {change &&
        row.incoming.pendingRequests.map((request) => (
          <div key={request.id} role="alert" className="flex flex-col gap-2 rounded-(--radius-s) bg-fill p-2">
            <span className="text-caption">
              {t(
                '{0} asks to let its agents start threads here. Choose the most access their threads get, then answer.',
                { 0: row.name },
              )}
            </span>
            {row.incoming.ceiling && (
              <div className={SETTINGS_CARD_LINE}>
                <span className="min-w-0 flex-1 truncate text-control">{t('Most access for its threads')}</span>
                <HostCeiling
                  deviceId={row.incoming.ceiling.id}
                  value={row.incoming.ceiling.maxAccess}
                  invoke={change}
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <RequestAnswers
                size="sm"
                decide={(answer) => void change('network.decidePermission', request.id, answer)}
              />
            </div>
          </div>
        ))}
      {change && row.incoming.linked && !row.incoming.pendingRequests.length && row.incoming.ceiling && (
        <>
          <div className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate text-control">{t('Most access for its threads')}</span>
            <HostCeiling deviceId={row.incoming.ceiling.id} value={row.incoming.ceiling.maxAccess} invoke={change} />
          </div>
          <div className={SETTINGS_CARD_LINE}>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-control">{t('Can read threads here by link')}</span>
              <span className="text-caption text-muted-foreground">
                {t('Only a thread whose link its agent was given. It can’t list or search threads.')}
              </span>
            </span>
            <HostReadsThreads
              deviceId={row.incoming.ceiling.id}
              value={!!row.incoming.ceiling.readsThreads}
              invoke={change}
            />
          </div>
        </>
      )}
    </SettingsCard>
  )
}

/** One direction row: plain-words label, optional status/reason caption, matching switch, and inline error with Try again. */
function DirectionRow({
  label,
  note,
  direction,
  work: { progress, error, retry },
  onCancel,
  onChange,
}: {
  label: string
  note: string | null
  direction: HostDirectionState
  work: DirectionWork
  onCancel: () => void
  onChange: (next: boolean) => void
}) {
  const asked = direction.pendingRequests.length > 0
  return (
    <div className="flex flex-col gap-1">
      <div className={SETTINGS_CARD_LINE}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-control">{label}</span>
          {note && <span className="text-caption text-muted-foreground">{note}</span>}
        </span>
        <div className="flex flex-none items-center gap-2">
          {(progress === 'waiting' || progress === 'approve') && (
            <Button variant="secondary" size="sm" onClick={onCancel}>
              {t('Cancel')}
            </Button>
          )}
          <Switch
            aria-label={label}
            // On while it links, so the switch answers the press; it goes back if linking fails.
            checked={progress ? progress !== 'unlinking' : direction.linked}
            disabled={!direction.canToggle || !!progress || asked}
            onCheckedChange={onChange}
          />
        </div>
      </div>
      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-caption text-bad">
          <span className="min-w-0 flex-1">{error}</span>
          {retry && (
            <Button variant="secondary" size="xs" onClick={retry}>
              {t('Try again')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Whether other hosts signed in to this host's Ramu account may ask to link themselves here for their agents.
 * Shown only while this host is listed in the account.
 */
function AccountAutoLink() {
  const invoke = useSettingsInvoke()
  const on = useSettingsEvents()
  const [status, setStatus] = useState<AccountStatus | null>(null)
  const reload = useCallback(() => invoke('account.status').then(setStatus, () => setStatus(null)), [invoke])
  useEffect(() => {
    void reload()
    return on('account:changed', () => void reload())
  }, [on, reload])
  if (!status?.signedIn || !status.listed) return null
  const label = t('Let hosts on my Ramu account ask to link')
  return (
    <SettingsRow className="settings-toggle mt-2">
      <SettingsLabel
        title={label}
        help={t(
          'Your other hosts signed in to {0} ask the first time their agents need this one, and wait until you allow them.',
          { 0: status.user?.email ?? '' },
        )}
      />
      <Switch
        aria-label={label}
        checked={status.hostAgents !== false}
        onCheckedChange={(next) =>
          void invoke('account.setHostAgents', next).then(reload, (cause) =>
            notifyError(errorText(cause), t('Ramu account')),
          )
        }
      />
    </SettingsRow>
  )
}
