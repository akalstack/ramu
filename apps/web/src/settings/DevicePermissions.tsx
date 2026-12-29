import { Button } from '@/components/desktop-button'
import {
  AUTOMATIC_PERMISSIONS,
  DEVICE_PERMISSIONS,
  permissionsFor,
  PERMISSION_HELP,
  PERMISSION_LABEL,
  REQUEST_ANSWERS,
  REQUEST_ANSWER_LABEL,
  grantActive,
  mayUse,
  type DevicePermission,
  type DevicePermissionsView,
  type PermissionAnswer,
  type PermissionGrant,
} from '@ramu/shared/devicePermissions'
import { repeat } from '@ramu/shared/repeat'
import type { Computer, NetworkDevice, NetworkStatus } from '@ramu/shared/types'
import { useCallback, useEffect, useState } from 'react'
import { Dropdown } from '../Menu'
import { SETTINGS_CARD_LINE } from './cards'
import { invokeOn } from '../ipc'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent, useHostRuntime } from '../workspace/workspace'
import { errorText } from '../lib/errors'
import { useStagedValue } from './stagedChanges'
import { Checkbox } from '@/components/desktop-checkbox'
import { Switch } from '@/components/ui/switch'
import { t } from '../i18n'
import { onHostChanges } from '../workspace/hostChanges'

/** Runs one host-only change to paired devices and shows the host's updated status. */
export type PermissionInvoke = (
  method:
    | 'network.setDevicePermission'
    | 'network.decidePermission'
    | 'network.setDefaultPermissions'
    | 'network.setHostAccess'
    | 'network.setHostReadsThreads'
    | 'network.setDeviceExpiry'
    | 'network.setDeviceLifetime'
    | 'network.revoke'
    | 'network.revokeOthers',
  ...args: unknown[]
) => Promise<void>

/** How long an active grant lasts, in a few words; null when it is not active. */
export function grantText(grant: PermissionGrant | null | undefined): string | null {
  if (!grant || !grantActive(grant, Date.now())) return null
  if (grant.session) return t('Allowed while connected')
  if (grant.until === null) return t('Allowed')
  return t('Allowed until {0}', {
    0: new Date(grant.until).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }),
  })
}

/** The answers to a request, as an approval offers them: Deny, Allow once, or Allow until turned off. */
export function RequestAnswers({
  decide,
  disabled,
  size,
}: {
  decide: (answer: PermissionAnswer) => void
  disabled?: boolean
  size?: 'sm'
}) {
  return (
    <>
      {[...REQUEST_ANSWERS].reverse().map((answer) => (
        <Button
          key={answer}
          size={size}
          variant={answer === 'always' ? 'default' : answer === 'once' ? 'secondary' : 'ghost'}
          disabled={disabled}
          onClick={() => decide(answer)}
        >
          {t(REQUEST_ANSWER_LABEL[answer])}
        </Button>
      ))}
    </>
  )
}

/** Devices asking for a permission, each answered with Allow, Allow once or Deny. */
export function PermissionRequests({ status, invoke }: { status: NetworkStatus; invoke: PermissionInvoke }) {
  if (!status.permissionRequests?.length) return null
  return (
    <>
      {status.permissionRequests.map((request) => (
        <div
          key={request.id}
          role="alert"
          className="mb-3 flex flex-col gap-2 rounded-(--radius-m) bg-fill p-[14px_16px]"
        >
          <strong className="text-control">
            {t('{0} asks for {1}', { 0: request.deviceName, 1: t(PERMISSION_LABEL[request.permission]) })}
          </strong>
          <span className="text-caption text-muted-foreground">{t(PERMISSION_HELP[request.permission])}</span>
          <div className="flex flex-wrap justify-end gap-2">
            <RequestAnswers
              size="sm"
              decide={(answer) => void invoke('network.decidePermission', request.id, answer)}
            />
          </div>
        </div>
      ))}
    </>
  )
}

/**
 * What a full-access device may use when it pairs, chosen where the code is shown, so a client is limited from the moment
 * the pairing link is made. The choice is this host's own, so the next device starts from it too. Agents is not offered:
 * it lets another computer's agents cause work here, so it is given to one computer under Linked hosts.
 */
export function NewDevicePermissions({
  status,
  invoke,
}: {
  status: NetworkStatus
  invoke: (permissions: DevicePermission[]) => Promise<unknown>
}) {
  const saved = status.defaultPermissions ?? AUTOMATIC_PERMISSIONS
  const [current, stageCurrent] = useStagedValue('network.defaultPermissions', [...saved], (value) =>
    invoke(value).then(() => {}),
  )
  const offered = DEVICE_PERMISSIONS.filter((permission) => permission !== 'agents')
  return (
    <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1 p-0 text-caption text-muted-foreground">{t('It can also use')}</legend>
      {offered.map((permission) => (
        <label key={permission} className="flex items-start gap-2 text-control" title={t(PERMISSION_HELP[permission])}>
          <Checkbox
            className="mt-0.5"
            checked={current.includes(permission)}
            onCheckedChange={(checked) =>
              stageCurrent(
                // Saved order, and Agents kept as the host had it, so turning one off and on again is no change.
                DEVICE_PERMISSIONS.filter((entry) =>
                  entry === permission ? checked === true : current.includes(entry),
                ),
              )
            }
          />
          <span className="flex min-w-0 flex-col">
            <span>{t(PERMISSION_LABEL[permission])}</span>
            <span className="text-caption text-muted-foreground">{t(PERMISSION_HELP[permission])}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

/** One permission of one device as a switch: on until turned off, or off so the device can ask for it. */
function PermissionSwitch({
  device,
  permission,
  invoke,
  label,
}: {
  device: NetworkDevice
  permission: DevicePermission
  invoke: PermissionInvoke
  label: string
}) {
  const grant = device.permissions?.[permission] ?? null
  const on = grantActive(grant ?? undefined, Date.now())
  const [checked, stage] = useStagedValue<boolean>(`permission:${device.id}:${permission}`, on, (value) =>
    invoke('network.setDevicePermission', device.id, permission, value ? 'allowed' : 'ask'),
  )
  return <Switch aria-label={label} checked={checked} onCheckedChange={stage} />
}

function PermissionLine({
  device,
  permission,
  invoke,
}: {
  device: NetworkDevice
  permission: DevicePermission
  invoke: PermissionInvoke
}) {
  const grant = device.permissions?.[permission] ?? null
  const label = t('{0} for {1}', { 0: t(PERMISSION_LABEL[permission]), 1: device.name })
  // A request answered with Allow once lasts until the device disconnects; switching it on makes it last.
  const lasting = grantText(grant)
  return (
    <div className={SETTINGS_CARD_LINE}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-control">{t(PERMISSION_LABEL[permission])}</span>
        <span className="text-caption text-muted-foreground">
          {lasting && lasting !== t('Allowed') ? lasting : t(PERMISSION_HELP[permission])}
        </span>
      </span>
      <PermissionSwitch device={device} permission={permission} invoke={invoke} label={label} />
    </div>
  )
}

/**
 * One paired device's permissions, each a switch. Off, the device can ask for it, and the request shows here. Agents is
 * set under Linked hosts, beside the pairing it makes and the access its threads get, so it is not repeated here.
 */
export function DevicePermissionList({ device, invoke }: { device: NetworkDevice; invoke: PermissionInvoke }) {
  if (device.role === 'viewer') return null
  return (
    <div className="flex flex-col gap-2">
      {permissionsFor(device.os)
        .filter((permission) => permission !== 'agents')
        .map((permission) => (
          <PermissionLine key={permission} device={device} permission={permission} invoke={invoke} />
        ))}
    </div>
  )
}

/** The most access threads get from a host pairing, set on the host they run on. */
export function HostCeiling({
  deviceId,
  value,
  invoke,
}: {
  deviceId: string
  value: 'edits' | 'auto' | 'full'
  invoke: PermissionInvoke
}) {
  const [access, stageAccess] = useStagedValue<string>(`ceiling:${deviceId}`, value, (next) =>
    invoke('network.setHostAccess', deviceId, next),
  )
  return (
    <>
      <Dropdown
        label={t('Most access for its threads')}
        value={access}
        options={[
          { value: 'edits', label: t('Allow edits') },
          { value: 'auto', label: t('Auto') },
          { value: 'full', label: t('Full access') },
        ]}
        onChange={stageAccess}
      />
      {access !== 'edits' && (
        <p className="m-0 text-caption text-need" role="note">
          {t(
            'The other host’s agent writes what these threads do. If it is compromised, it can run commands here without asking you.',
          )}
        </p>
      )}
    </>
  )
}

/** Whether a linked host's agents may read a thread here by its link, set on the host that has the threads. */
export function HostReadsThreads({
  deviceId,
  value,
  invoke,
}: {
  deviceId: string
  value: boolean
  invoke: PermissionInvoke
}) {
  const [on, stage] = useStagedValue<boolean>(`reads-threads:${deviceId}`, value, (next) =>
    invoke('network.setHostReadsThreads', deviceId, next),
  )
  return <Switch aria-label={t('Can read threads here by link')} checked={on} onCheckedChange={stage} />
}

/** What this device holds on another host, followed while a request waits for that host's answer. */
function useHostPermissions(host: string) {
  const [view, setView] = useState<DevicePermissionsView | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(
    () =>
      invokeOn(host, 'device.permissions').then(
        (next) => {
          setView(next)
          setError('')
        },
        (reason) => {
          setView(null)
          setError(errorText(reason))
        },
      ),
    [host],
  )
  useEffect(() => {
    void load()
    return onHostEvent(host, 'device:permissions', () => void load())
  }, [host, load])
  // A host this window does not stream events from still answers: look again while a request waits.
  const waiting = !!view?.pending.length
  useEffect(() => {
    if (!waiting) return
    return repeat(load, 4000)
  }, [waiting, load])
  const request = (permissions: DevicePermission[]) =>
    Promise.all(permissions.map((permission) => invokeOn(host, 'device.requestPermission', permission))).then(
      load,
      (reason) => setError(errorText(reason)),
    )
  return { view, error, request }
}

const HOST_PERMISSIONS = DEVICE_PERMISSIONS.filter((permission) => permission !== 'agents')
const labels = (permissions: DevicePermission[]) =>
  permissions.map((permission) => t(PERMISSION_LABEL[permission])).join(', ')

/**
 * On a host's row: what this device still lacks there, with one tap to ask for all of it. A device holding everything
 * sees no permission line at all. Agents are switched on under Linked hosts.
 */
export function HostAccess({ computer }: { computer: Computer }) {
  const { view, error, request } = useHostPermissions(computer.id)
  if (!view) return error ? <p className="m-0 text-caption text-muted-foreground">{error}</p> : null
  const now = Date.now()
  const missing = HOST_PERMISSIONS.filter((permission) => !grantActive(view.permissions[permission] ?? undefined, now))
  const declined = missing.filter((permission) => view.blocked?.includes(permission))
  const asked = missing.filter((permission) => view.pending.includes(permission) && !declined.includes(permission))
  const askable = missing.filter((permission) => !declined.includes(permission) && !asked.includes(permission))
  const notes = [
    askable.length ? t('Not allowed: {0}', { 0: labels(askable) }) : '',
    asked.length ? t('Waiting for {0} to allow {1}', { 0: computer.name, 1: labels(asked) }) : '',
    declined.length ? t('Declined by the host: {0}', { 0: labels(declined) }) : '',
  ].filter(Boolean)
  return (
    <>
      {notes.length > 0 && (
        <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
          <span className="min-w-0 flex-1">{notes.join(' · ')}</span>
          {askable.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => void request(askable)}>
              {t('Request')}
            </Button>
          )}
        </div>
      )}
      {error && <p className="m-0 text-caption text-bad">{error}</p>}
    </>
  )
}

/** In a host's connection settings: each thing this device may do there, with a request for anything missing. */
export function HostPermissionList({ computer }: { computer: Computer }) {
  const { view, error, request } = useHostPermissions(computer.id)
  if (!view) return error ? <p className="m-0 text-caption text-muted-foreground">{error}</p> : null
  return (
    <div className="flex flex-col gap-2">
      {HOST_PERMISSIONS.map((permission) => {
        const grant = view.permissions[permission]
        const asked = view.pending.includes(permission)
        const declined = !grant && !!view.blocked?.includes(permission)
        return (
          <div key={permission} className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate text-control">{t(PERMISSION_LABEL[permission])}</span>
            <span className="flex-none text-caption text-muted-foreground">
              {declined ? t('Declined by the host') : (grantText(grant) ?? t('Not allowed'))}
            </span>
            {!grant && !declined && (
              <Button size="sm" variant="secondary" disabled={asked} onClick={() => void request([permission])}>
                {asked ? t('Asked') : t('Request')}
              </Button>
            )}
          </div>
        )
      })}
      {error && <p className="m-0 text-caption text-bad">{error}</p>}
    </div>
  )
}

/** Shown where a host refused for a missing permission: one tap asks the person at that host for it. */
export function PermissionNeeded({ host, permission }: { host: string; permission: DevicePermission | null }) {
  const [asked, setAsked] = useState<DevicePermission | null>(null)
  if (!permission) return null
  return (
    <span className="flex flex-wrap items-center gap-2 text-caption">
      {t('This device needs {0} on this host.', { 0: t(PERMISSION_LABEL[permission]) })}
      <Button
        size="sm"
        variant="secondary"
        disabled={asked === permission}
        onClick={() =>
          void invokeOn(host, 'device.requestPermission', permission).then(
            () => setAsked(permission),
            () => setAsked(permission),
          )
        }
      >
        {asked === permission ? t('Asked · allow it on the host') : t('Request access')}
      </Button>
    </span>
  )
}

/**
 * Whether this computer should be offered a control that needs `permission` on the host it is viewing. The host this
 * window runs on grants everything; another host is read and followed as it decides, and an unknown answer offers the
 * control so the host's own refusal still explains.
 */
export function useMayUse(permission: DevicePermission): boolean {
  const host = useHost()
  const { on } = useHostRuntime()
  const [view, setView] = useState<DevicePermissionsView | null>(null)
  const { isLocal, id } = host
  useEffect(() => {
    setView(null)
    if (isLocal) return
    let disposed = false
    const load = () =>
      invokeOn(id, 'device.permissions').then(
        (next) => !disposed && setView(next),
        () => !disposed && setView(null),
      )
    void load()
    const off = onHostChanges(on, ['device:permissions'], () => void load())
    return () => {
      disposed = true
      off()
    }
  }, [id, isLocal, on])
  return isLocal || mayUse(view, permission, Date.now())
}
