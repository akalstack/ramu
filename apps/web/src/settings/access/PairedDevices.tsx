import { useState, type ReactNode } from 'react'
import { ChevronDown, MoreHorizontal } from '@/icons'
import type { DeviceChange, NetworkDevice, NetworkStatus } from '@ramu/shared/types'
import { deviceChangeText, deviceRefusalText } from '@ramu/shared/deviceChanges'
import { missingPermissions, pairingExpiry, PERMISSION_LABEL } from '@ramu/shared/devicePermissions'
import { osLine } from '@ramu/shared/deviceOs'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { DeviceIcon } from '@/components/device-icon'
import { Dialog as ConfirmDialog, Dropdown, Menu, timeAgo } from '../../Menu'
import { errorText } from '../../lib/errors'
import { notifyError } from '../../chat/Notifications'
import { t } from '../../i18n'
import { SETTINGS_CARD_LINE, SettingsEmpty } from '../cards'
import { DevicePermissionList, PermissionRequests, type PermissionInvoke } from '../DevicePermissions'
import { RenameDialog } from '../RenameDialog'
import { useSettingsInvoke } from '../SettingsScope'
import { useStagedValue } from '../stagedChanges'
import { AccessSection } from './AccessSection'

/** The usual choices, plus the current value when it is something else (set from the command line). */
function lifetimeOptions(current: number | 'never', saved: boolean) {
  const days = [30, 90, 180, 365]
  const options = days.map((value) => ({ value: String(value), label: t('{0} days', { 0: value }) }))
  if (typeof current === 'number' && !days.includes(current))
    options.push({ value: String(current), label: t('{0} days', { 0: current }) })
  options.push({ value: 'never', label: t('Never expire') })
  if (saved) options.push({ value: 'default', label: t('Use the server default') })
  return options.sort(
    (a, b) =>
      Number(a.value === 'never' || a.value === 'default') - Number(b.value === 'never' || b.value === 'default') ||
      Number(a.value) - Number(b.value),
  )
}

/** What a paired device may do, in a few words for its collapsed row. */
function deviceSummary(device: NetworkDevice): string {
  return [osLine(device.os), accessSummary(device)].filter(Boolean).join(' · ')
}
function accessSummary(device: NetworkDevice): string {
  if (device.role === 'viewer') return t('View only')
  const missing = missingPermissions(device, Date.now())
  // Full access names what was held back from it, so a device cut back says how without opening it.
  return missing.length
    ? t('Full access without {0}', { 0: missing.map((permission) => t(PERMISSION_LABEL[permission])).join(', ') })
    : t('Full access')
}

/** When a pairing ends, in a few words. */
function expiryText(expiresAt: number, now: number): string {
  const { text, values, date } = pairingExpiry(expiresAt, now)
  return date ? t(text, { 0: new Date(date).toLocaleDateString(undefined, { dateStyle: 'medium' }) }) : t(text, values)
}

/** Asks before a device stops working here; it pairs again to come back. */
export function RemoveDevice({
  name,
  onCancel,
  onConfirm,
}: {
  name: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <ConfirmDialog
      danger
      title={t('Remove {0}?', { 0: name })}
      confirmLabel={t('Remove')}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <p>{t('It stops working right away and must be paired again to reconnect.')}</p>
    </ConfirmDialog>
  )
}

/**
 * The phones and computers paired with this host, each with what it may do and when it was last seen, Remove, and
 * each one's permissions and how long it stays paired one click away.
 */
export function PairedDevices({
  status,
  onStatus,
  connect,
}: {
  status: NetworkStatus
  onStatus: (status: NetworkStatus) => void
  /** Connect a device, first among the section's actions. */
  connect?: ReactNode
}) {
  const invoke = useSettingsInvoke()
  const [renaming, setRenaming] = useState<NetworkDevice | null>(null)
  const [removing, setRemoving] = useState<NetworkDevice | null>(null)
  const [removingOthers, setRemovingOthers] = useState(false)
  const fail = (error: unknown) => notifyError(errorText(error), t('Devices & access'))
  const change: PermissionInvoke = async (method, ...args) => {
    try {
      onStatus(await (invoke as (method: string, ...args: unknown[]) => Promise<NetworkStatus>)(method, ...args))
    } catch (error) {
      fail(error)
    }
  }
  // Another host's agents are listed under Linked hosts, with the access their threads get.
  const devices = status.devices.filter((device) => device.kind !== 'host')
  // Set when this computer manages another host's devices: it is one of them, and that host keeps the limits.
  const self = status.self
  const others = devices.filter((device) => device.id !== self)
  const [lifetime, stageLifetime] = useStagedValue(
    'network.deviceLifetime',
    String(status.deviceLifetime?.days),
    (value) =>
      change('network.setDeviceLifetime', value === 'default' ? null : value === 'never' ? 'never' : Number(value)),
  )
  return (
    <AccessSection
      title={t('Devices')}
      help={t(
        'Phones and computers paired with this host, and what each may use. Open one to change it; remove it and it must pair again.',
      )}
      actions={
        <>
          {others.length > (self ? 0 : 1) && (
            <Button variant="ghost" size="sm" onClick={() => setRemovingOthers(true)}>
              {/* On the host itself every device listed is another one; from a device in the list, it keeps itself. */}
              {self ? t('Remove others') : t('Remove all…')}
            </Button>
          )}
          {connect}
        </>
      }
    >
      {!self && <PermissionRequests status={status} invoke={change} />}
      {devices.map((device) => (
        <PairedDeviceRow
          key={device.id}
          device={device}
          self={device.id === self}
          limits={!self}
          invoke={change}
          onRemove={() => setRemoving(device)}
          onRename={() => setRenaming(device)}
          hostDays={status.deviceLifetime.days}
        />
      ))}
      {!devices.length && (
        <SettingsEmpty>
          {t('No devices paired yet. Connect a phone or another computer with Connect a device.')}
        </SettingsEmpty>
      )}
      <DeviceChanges changes={status.changes ?? []} />
      {!self && status.deviceLifetime && (
        <SettingsRow>
          <SettingsLabel
            title={t('Keep devices paired')}
            help={t(
              'A device unused for this long must be paired again. Each use resets the timer. Changes apply when each device next connects.',
            )}
          />
          <Dropdown
            label={t('Keep devices paired')}
            value={lifetime}
            options={lifetimeOptions(status.deviceLifetime.days, status.deviceLifetime.saved)}
            onChange={stageLifetime}
          />
        </SettingsRow>
      )}
      {renaming && (
        <RenameDialog
          title={t('Rename {0}', { 0: renaming.name })}
          help={t('This host lists it under this name.')}
          name={renaming.name}
          original={renaming.pairedName ?? renaming.name}
          onSave={async (name) => onStatus(await invoke('network.renameDevice', renaming.id, name))}
          onClose={() => setRenaming(null)}
        />
      )}
      {removing && (
        <RemoveDevice
          name={removing.name}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            void change('network.revoke', removing.id)
            setRemoving(null)
          }}
        />
      )}
      {removingOthers && (
        <ConfirmDialog
          danger
          title={t('Remove {0} devices?', { 0: others.length })}
          confirmLabel={t('Remove all')}
          onCancel={() => setRemovingOthers(false)}
          onConfirm={() => {
            setRemovingOthers(false)
            void change('network.revokeOthers')
          }}
        >
          <p>
            {t(
              'Every phone and computer paired here stops working right away and must pair again. This computer keeps working, and so do linked hosts.',
            )}
          </p>
        </ConfirmDialog>
      )}
    </AccessSection>
  )
}

/** What paired devices changed here lately, newest first, so a removal made from a phone is never a mystery. */
function DeviceChanges({ changes }: { changes: DeviceChange[] }) {
  if (!changes.length) return null
  return (
    <div className="mt-3 flex flex-col gap-1" role="list" aria-label={t('Changes from other devices')}>
      <span className="text-caption font-medium text-muted-foreground">{t('Changes from other devices')}</span>
      {changes.slice(0, 5).map((change) => (
        <span key={change.id} role="listitem" className="text-caption text-muted-foreground">
          {`${deviceChangeText(change, t)} · ${timeAgo(change.at)}`}
        </span>
      ))}
    </div>
  )
}

/** How long one device stays paired without use: its own choice, or the same as every other device here. */
function DeviceExpiry({
  device,
  hostDays,
  invoke,
}: {
  device: NetworkDevice
  hostDays: number | 'never'
  invoke: PermissionInvoke
}) {
  const current = device.lifetimeDays === undefined ? 'default' : String(device.lifetimeDays)
  const [value, stage] = useStagedValue<string>(`expiry:${device.id}`, current, (next) =>
    invoke('network.setDeviceExpiry', device.id, next === 'default' || next === 'never' ? next : Number(next)),
  )
  const sameAsOthers = hostDays === 'never' ? t('Never expire') : t('{0} days', { 0: hostDays })
  return (
    <div className={SETTINGS_CARD_LINE}>
      <SettingsLabel
        title={t('Keep paired')}
        help={t('Unused this long, it must pair again. Using it renews the time.')}
      />
      <Dropdown
        label={t('Keep {0} paired', { 0: device.name })}
        value={value}
        onChange={stage}
        options={[
          { value: 'default', label: t('Like other devices ({0})', { 0: sameAsOthers }) },
          ...lifetimeOptions(device.lifetimeDays ?? hostDays, false),
        ]}
      />
    </div>
  )
}

/**
 * One paired device as a single row: name, what it may do and when it was last seen, with Rename and Remove in its
 * menu. On the host itself the row opens to the device's permissions and how long it stays paired, in one fold.
 */
function PairedDeviceRow({
  device,
  self,
  limits,
  invoke,
  onRemove,
  onRename,
  hostDays,
}: {
  device: NetworkDevice
  /** This computer itself, on another host's list. */
  self: boolean
  /** Its permissions and pairing time, which only the host itself sets. */
  limits: boolean
  invoke: PermissionInvoke
  onRemove: () => void
  onRename: () => void
  /** This host's default pairing lifetime, which a device follows unless it has its own. */
  hostDays: number | 'never'
}) {
  const [open, setOpen] = useState(false)
  const seen = device.lastSeenAt ? timeAgo(device.lastSeenAt) : t('never')
  // When it must pair again, in the row itself, so an expiring device is seen without opening it.
  const expiry = device.expiresAt ? expiryText(device.expiresAt, Date.now()) : ''
  const summary = (
    <>
      <span className="flex size-8 flex-none items-center justify-center rounded-(--radius-s) bg-hover text-muted-foreground">
        <DeviceIcon os={device.os} name={device.name} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-control font-medium text-foreground">
            {self ? t('{0} (this computer)', { 0: device.name }) : device.name}
          </span>
        </span>
        <span className="truncate text-caption text-muted-foreground">
          {[deviceSummary(device), t('last seen {0}', { 0: seen }), expiry].filter(Boolean).join(' · ')}
        </span>
        {device.refused && (
          <span className="text-caption text-need">
            {`${t(deviceRefusalText(device.refused), { 0: device.name })} ${timeAgo(device.refused.at)}`}
          </span>
        )}
      </span>
    </>
  )
  const menu = (
    <Menu
      label={t('More for {0}', { 0: device.name })}
      icon={<MoreHorizontal size={15} />}
      align="end"
      items={[
        { key: 'rename', label: t('Rename…'), onSelect: onRename },
        { key: 'remove', label: t('Remove…'), danger: true, onSelect: onRemove },
      ]}
    />
  )
  const label = [
    t('{0}, {1}, last seen {2}', {
      0: device.name,
      1: deviceSummary(device),
      2: seen,
    }),
    expiry,
    device.refused ? t(deviceRefusalText(device.refused), { 0: device.name }) : '',
  ]
    .filter(Boolean)
    .join(', ')
  if (!limits)
    return (
      <SettingsRow className="flex items-center gap-2 p-1.5">
        <span className="flex min-w-0 flex-1 items-center gap-3 px-2.5 py-2.5" aria-label={label}>
          {summary}
        </span>
        {menu}
      </SettingsRow>
    )
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<SettingsRow className="settings-stack gap-0 p-1.5" />}>
      <div className="row-fill flex items-center gap-1 rounded-(--radius-s) pr-1">
        <CollapsibleTrigger
          render={
            <RowButton
              size="lg"
              className="row-main min-w-0 flex-1 rounded-(--radius-s) px-2.5 py-2.5"
              aria-label={label}
            />
          }
        >
          {summary}
          <ChevronDown
            size={16}
            className={`flex-none text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </CollapsibleTrigger>
        {menu}
      </div>
      <CollapsibleContent className="flex flex-col gap-2 px-2.5 pt-1 pb-2.5">
        <DevicePermissionList device={device} invoke={invoke} />
        <DeviceExpiry device={device} hostDays={hostDays} invoke={invoke} />
        <span className="text-caption text-muted-foreground">
          {`${device.expiresAt ? t('Expires {0}', { 0: new Date(device.expiresAt).toLocaleDateString() }) : t('Never expires')} · ${t('Paired {0}', { 0: new Date(device.createdAt).toLocaleDateString() })}`}
        </span>
      </CollapsibleContent>
    </Collapsible>
  )
}
