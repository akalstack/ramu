import { useCallback, useEffect, useRef, useState } from 'react'
import type { AccountStatus, ListedHostInfo } from '@ramu/shared/account'
import type { AgentHostSummary, Computer, NetworkDevice, NetworkStatus } from '@ramu/shared/types'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dialog as ConfirmDialog, timeAgo } from '../../Menu'
import { invoke } from '../../ipc'
import { errorText } from '../../lib/errors'
import { notifyError } from '../../chat/Notifications'
import { t } from '../../i18n'
import { linkHost, type LinkProgress } from '../../workspace/linkHost'
import { agentSenders, linkedHostRows, type LinkedHostRow } from '../agentHostLinks'
import { SETTINGS_CARD_LINE, SettingsCard, SettingsCardList, SettingsEmpty } from '../cards'
import { AgentsPermissionChoice, HostCeiling, RequestAnswers, type PermissionInvoke } from '../DevicePermissions'
import { useSettingsEvents, useSettingsInvoke } from '../SettingsScope'
import { AccessSection } from './AccessSection'
import { RemoveDevice } from './PairedDevices'
import { onHostChanges } from '../../workspace/hostChanges'

/**
 * Hosts whose agents work together, one card per host with both directions named: whether agents here start threads
 * there, and whether its agents start threads here with the most access those threads get. `status` is this host's,
 * absent while Settings shows another host, whose own page shows who links to it.
 */
export function LinkedHosts({
  computers,
  status,
  onStatus,
}: {
  computers: Computer[]
  status?: NetworkStatus
  onStatus?: (status: NetworkStatus) => void
}) {
  const settingsInvoke = useSettingsInvoke()
  const [hosts, setHosts] = useState<AgentHostSummary[] | null>(null)
  const [listed, setListed] = useState<ListedHostInfo[]>([])
  const [linkAll, setLinkAll] = useState(0)
  const [forgetting, setForgetting] = useState<AgentHostSummary | null>(null)
  const refresh = useCallback(() => invoke('network.agentHosts').then(setHosts, () => setHosts([])), [])
  const on = useSettingsEvents()
  // A host links or unlinks from the other side; what announces it is its device, and coming back to the window.
  useEffect(() => {
    const again = () => void refresh()
    window.addEventListener('focus', again)
    const off = onHostChanges(on, ['devices:changed'], again)
    return () => {
      window.removeEventListener('focus', again)
      off()
    }
  }, [on, refresh])
  useEffect(() => {
    void refresh()
    let alive = true
    invoke('account.hosts').then(
      (next) => alive && setListed(next),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [refresh])
  const change: PermissionInvoke = async (method, ...args) => {
    if (!onStatus) return
    try {
      onStatus(
        await (settingsInvoke as (method: string, ...args: unknown[]) => Promise<NetworkStatus>)(method, ...args),
      )
    } catch (error) {
      notifyError(errorText(error), t('Devices & access'))
    }
  }
  const here = computers.find((computer) => computer.local)?.name ?? t('This computer')
  const rows = hosts
    ? linkedHostRows({ computers, hosts, listed, incoming: status ? agentSenders(status.devices) : [] })
    : []
  const unlinked = rows.filter((row) => !row.outgoing && (row.target.computer || row.target.listed))
  return (
    <AccessSection
      title={t('Linked hosts')}
      help={t(
        'Agents on one host can start and follow threads on another. You approve every start on the host that sends it, and a thread started there gets at most the access that host allows, never more than the thread that asked.',
      )}
    >
      {hosts && !rows.length && (
        <SettingsEmpty>
          {t(
            'No other hosts yet. Add one under Hosts you use, or sign in to your Ramu account on both, then link it here.',
          )}
        </SettingsEmpty>
      )}
      {rows.length > 0 && (
        <SettingsCardList>
          {rows.map((row) => (
            <HostLinkCard
              key={row.key}
              row={row}
              here={here}
              onHosts={setHosts}
              onForget={setForgetting}
              linkAll={linkAll}
              status={status}
              change={onStatus ? change : undefined}
            />
          ))}
        </SettingsCardList>
      )}
      {unlinked.length > 1 && (
        <div className="mt-2 flex justify-end">
          <Button variant="secondary" size="sm" onClick={() => setLinkAll((seq) => seq + 1)}>
            {t('Link all')}
          </Button>
        </div>
      )}
      {status && <AccountAutoLink />}
      {forgetting && (
        <ConfirmDialog
          danger
          title={t('Forget {0}?', { 0: forgetting.name })}
          confirmLabel={t('Forget')}
          onCancel={() => setForgetting(null)}
          onConfirm={() => {
            const host = forgetting
            setForgetting(null)
            void invoke('network.forgetAgentHost', host.id).then(setHosts, (error) =>
              notifyError(errorText(error), t('Linked hosts')),
            )
          }}
        >
          <p>
            {t(
              'Agents on {0} stop starting threads there. Threads already started there keep running. Remove device {1} on that host to end the pairing there too.',
              { 0: here, 1: forgetting.deviceId },
            )}
          </p>
        </ConfirmDialog>
      )}
    </AccessSection>
  )
}

/** One other host: "here → there" with Link or Forget, and "there → here" with what its agents may do here. */
function HostLinkCard({
  row,
  here,
  onHosts,
  onForget,
  linkAll,
  status,
  change,
}: {
  row: LinkedHostRow
  here: string
  onHosts: (hosts: AgentHostSummary[]) => void
  onForget: (host: AgentHostSummary) => void
  linkAll: number
  status?: NetworkStatus
  change?: PermissionInvoke
}) {
  const [progress, setProgress] = useState<LinkProgress | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const canLink = !!(row.target.computer || row.target.listed)
  const link = () => {
    if (progress || row.outgoing || !canLink) return
    const controller = new AbortController()
    abort.current = controller
    setError('')
    const onProgress = (next: LinkProgress, shown?: string) => {
      setProgress(next)
      if (shown) setCode(shown)
    }
    linkHost(row.target, onProgress, controller.signal).then(
      (next) => {
        setProgress(null)
        onHosts(next)
      },
      (reason) => {
        setProgress(null)
        if (!controller.signal.aborted) setError(errorText(reason))
      },
    )
  }
  useEffect(() => {
    if (linkAll) link()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per use of Link all
  }, [linkAll])
  const outLabel = `${here} → ${row.name}`
  const inLabel = `${row.name} → ${here}`
  const requests = (status?.permissionRequests ?? []).filter(
    (request) => request.permission === 'agents' && row.incoming.some((device) => device.id === request.deviceId),
  )
  const incomingOn = row.incoming.some((device) => device.kind === 'host' || !!device.agentHost)
  const meta =
    row.outgoing && incomingOn
      ? t('Linked both ways')
      : row.outgoing
        ? t('Agents on {0} start threads on {1}', { 0: here, 1: row.name })
        : incomingOn
          ? t('Agents on {0} start threads on {1}', { 0: row.name, 1: here })
          : t('Not linked')
  return (
    <SettingsCard title={row.name} meta={meta}>
      <div className={SETTINGS_CARD_LINE}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-control">{outLabel}</span>
          <span className="text-caption text-muted-foreground">
            {row.outgoing
              ? t('Linked')
              : progress === 'approve'
                ? t('Allow it on {name}, or on a device paired with it, when it shows {code}', {
                    name: row.name,
                    code,
                  })
                : progress === 'waiting'
                  ? t('Waiting for {0} to allow it there', { 0: row.name })
                  : progress === 'linking'
                    ? t('Linking…')
                    : canLink
                      ? t('Not linked')
                      : t('Connect to {0} under Hosts you use to link it', { 0: row.name })}
          </span>
        </span>
        {row.outgoing ? (
          <Button variant="secondary" size="sm" onClick={() => onForget(row.outgoing!)}>
            {t('Forget')}
          </Button>
        ) : progress === 'waiting' ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              abort.current?.abort()
              setProgress(null)
            }}
          >
            {t('Cancel')}
          </Button>
        ) : (
          canLink && (
            <Button variant="secondary" size="sm" disabled={!!progress} onClick={link}>
              {t('Link')}
            </Button>
          )
        )}
      </div>
      {error && <p className="m-0 text-caption text-bad">{error}</p>}
      {change &&
        row.incoming.map((device) => (
          <IncomingLine
            key={device.id}
            device={device}
            label={inLabel}
            request={requests.find((request) => request.deviceId === device.id)}
            change={change}
          />
        ))}
    </SettingsCard>
  )
}

/** Whether one of that host's pairings lets its agents start threads here, and the most access their threads get. */
function IncomingLine({
  device,
  label,
  request,
  change,
}: {
  device: NetworkDevice
  label: string
  request?: NetworkStatus['permissionRequests'][number]
  change: PermissionInvoke
}) {
  const [removing, setRemoving] = useState(false)
  const ceiling = device.agentHost ?? { id: device.id, maxAccess: device.maxAccess ?? 'edits' }
  const on = device.kind === 'host' || !!device.agentHost
  return (
    <>
      <div className={SETTINGS_CARD_LINE}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-control">{label}</span>
          {device.kind === 'host' && (
            <span className="text-caption text-muted-foreground">
              {t('Added with a code · last seen {0}', {
                0: device.lastSeenAt ? timeAgo(device.lastSeenAt) : t('never'),
              })}
            </span>
          )}
        </span>
        {device.kind === 'host' ? (
          <Button variant="secondary" size="sm" onClick={() => setRemoving(true)}>
            {t('Remove')}
          </Button>
        ) : (
          !request && <AgentsPermissionChoice device={device} invoke={change} />
        )}
      </div>
      {request && (
        <div role="alert" className="flex flex-col gap-2 rounded-(--radius-s) bg-fill p-2">
          <span className="text-caption">
            {t(
              '{0} asks to let its agents start threads here. Choose the most access their threads get, then answer.',
              {
                0: device.name,
              },
            )}
          </span>
          <div className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate text-control">{t('Most access for its threads')}</span>
            <HostCeiling deviceId={ceiling.id} value={ceiling.maxAccess} invoke={change} />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <RequestAnswers
              size="sm"
              decide={(answer) => void change('network.decidePermission', request.id, answer)}
            />
          </div>
        </div>
      )}
      {on && !request && (
        <div className={SETTINGS_CARD_LINE}>
          <span className="min-w-0 flex-1 truncate text-control">{t('Most access for its threads')}</span>
          <HostCeiling deviceId={ceiling.id} value={ceiling.maxAccess} invoke={change} />
        </div>
      )}
      {removing && (
        <RemoveDevice
          name={device.name}
          onCancel={() => setRemoving(false)}
          onConfirm={() => {
            void change('network.revoke', device.id)
            setRemoving(false)
          }}
        />
      )}
    </>
  )
}

/**
 * Whether other hosts signed in to this host's Ramu account link themselves here the first time their agents need it,
 * with no one asked. Shown only while this host is listed in the account, since nothing reaches it through the account
 * otherwise.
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
          'Your other hosts signed in to {0} ask the first time their agents need this one, and wait until you allow them. Their threads get at most Allow edits unless you raise it on their card, and every start is still approved on the host that sends it.',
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
