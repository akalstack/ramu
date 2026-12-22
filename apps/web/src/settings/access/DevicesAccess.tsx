import { useContext } from 'react'
import type { Computer } from '@ramu/shared/types'
import { t, useLanguage } from '../../i18n'
import { useComputers } from '../../workspace/computers'
import { refusedPermission } from '@ramu/shared/devicePermissions'
import { PermissionNeeded } from '../DevicePermissions'
import { SettingsScopeContext } from '../SettingsScope'
import type { DraftProps } from '../ToggleRow'
import { AccessSection } from './AccessSection'
import { AccountDevices } from './AccountDevices'
import { ConnectDeviceButton } from './ConnectDevice'
import { HostsYouUse } from './HostsYouUse'
import { LinkedHosts } from './LinkedHosts'
import { PairedDevices } from './PairedDevices'
import { ReachableFrom } from './ReachableFrom'
import { useNetworkStatus } from './useNetworkStatus'

/**
 * Settings › Hosts and phones, in the order a person sets a host up: who can reach it, the devices that use it (with
 * Connect a device), devices on the Ramu account, hosts whose agents work together, then the hosts this computer uses.
 */
export function DevicesAccessSettings(props: DraftProps) {
  useLanguage()
  const state = useComputers()
  const settingsScope = useContext(SettingsScopeContext)
  if (!state) return null
  const here = state.computers.find((computer) => computer.id === (settingsScope?.primaryId ?? state.current))
  return (
    <div className="settings-form flex flex-col gap-0">
      {here?.local === false ? (
        <OtherHost host={here} computers={state.computers} />
      ) : (
        <ThisHost {...props} computers={state.computers} />
      )}
      <HostsYouUse state={state} />
    </div>
  )
}

/** Everything about who reaches the host this window runs on, read from one status that follows pairings as they land. */
function ThisHost({ computers, ...props }: DraftProps & { computers: Computer[] }) {
  const [status, setStatus, reload] = useNetworkStatus(2500)
  const local = computers.find((computer) => computer.local)
  if (!status) return null
  return (
    <>
      <ReachableFrom {...props} status={status} onStatus={setStatus} />
      <PairedDevices
        status={status}
        onStatus={setStatus}
        connect={<ConnectDeviceButton onClosed={() => void reload()} />}
      />
      <AccountDevices />
      <LinkedHosts viewedHost={local} computers={computers} status={status} onStatus={setStatus} />
    </>
  )
}

/**
 * Another host's devices, managed from here when this computer has full access and that host's Change settings
 * permission; how that host is reached stays on it. Without the permission, one tap asks the person there for it.
 */
function OtherHost({ host, computers }: { host: Computer; computers: Computer[] }) {
  const [status, setStatus, reload, error] = useNetworkStatus(2500)
  if (error) {
    const permission = refusedPermission(error)
    return (
      <>
        <AccessSection
          title={t('Devices')}
          help={
            permission
              ? t('You are looking at {0}. To connect and remove its devices from here, it needs to allow this.', {
                  0: host.name,
                })
              : t(
                  'You are looking at {0}. Its devices are managed on that host, or from a device with full access and its Change settings permission.',
                  { 0: host.name },
                )
          }
        >
          <PermissionNeeded host={host.id} permission={permission} />
        </AccessSection>
        <LinkedHosts viewedHost={host} computers={computers} statusError={error} />
      </>
    )
  }
  if (!status) return null
  return (
    <>
      <PairedDevices
        status={status}
        onStatus={setStatus}
        connect={<ConnectDeviceButton onClosed={() => void reload()} />}
      />
      <LinkedHosts viewedHost={host} computers={computers} status={status} onStatus={setStatus} />
    </>
  )
}
