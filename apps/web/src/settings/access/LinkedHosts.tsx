import { useCallback, useEffect, useState } from 'react'
import type { AgentHostSummary, Computer, NetworkDevice, NetworkStatus } from '@ramu/shared/types'
import { SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dialog as ConfirmDialog, timeAgo } from '../../Menu'
import { invoke } from '../../ipc'
import { errorText } from '../../lib/errors'
import { notifyError } from '../../chat/Notifications'
import { t } from '../../i18n'
import { agentReachable, agentSenders, agentsOnEverywhere, unlistedAgentHosts } from '../agentHostLinks'
import { SETTINGS_CARD_LINE, SettingsCard, SettingsCardList, SettingsEmpty, SettingsSectionHead } from '../cards'
import { AgentsOnHost, AgentsPermissionLine, HostCeiling, type PermissionInvoke } from '../DevicePermissions'
import { useSettingsInvoke } from '../SettingsScope'
import { AccessSection } from './AccessSection'
import { AccountHostLinks } from './AccountHostLinks'
import { RemoveDevice } from './PairedDevices'

/**
 * Hosts whose agents work together: the hosts agents here may start threads on, and, on this host, the hosts whose
 * agents start threads here with the most access those threads get. `status` is this host's, absent while Settings
 * shows another host, whose own page lists who links to it.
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
  const [hosts, setHosts] = useState<AgentHostSummary[] | null>(null)
  const [everywhere, setEverywhere] = useState({ on: false, seq: 0 })
  const [forgetting, setForgetting] = useState<AgentHostSummary | null>(null)
  const refresh = useCallback(() => invoke('network.agentHosts').then(setHosts, () => setHosts([])), [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  const reachable = agentReachable(computers).flatMap((computer) =>
    computer.url ? [{ ...computer, url: computer.url }] : [],
  )
  // A host linked through the Ramu account is listed with the account's hosts instead.
  const unlisted = unlistedAgentHosts(hosts ?? [], computers).filter((host) => !host.listedId)
  const incoming = status ? agentSenders(status.devices) : []
  const agents = { hosts, refresh, everywhere }
  return (
    <AccessSection
      title={t('Linked hosts')}
      help={t(
        'Agents on one host can start and follow threads on another. Every start asks you on the host that sends it.',
      )}
    >
      {!reachable.length && !unlisted.length && !incoming.length && (
        <SettingsEmpty>
          {t('No linked hosts. Add another host under Hosts you use, then let agents here start threads on it.')}
        </SettingsEmpty>
      )}
      {reachable.length > 0 && (
        <SettingsSectionHead
          title={t('Agents here on other hosts')}
          help={t('Each host allows it for this computer on its own side; turning one on asks it.')}
        />
      )}
      {reachable.length > 0 && (
        <div className="mb-4 flex flex-col gap-1 rounded-(--radius-m) bg-fill px-4 py-2">
          {reachable.map((computer) => (
            <AgentsOnHost key={computer.id} computer={computer} agents={agents} />
          ))}
        </div>
      )}
      {reachable.length > 1 && (
        <SettingsRow className="settings-toggle">
          <SettingsLabel
            title={t('Agents on all hosts')}
            help={t('Let agents here start threads on every connected host. A host that has not allowed it is asked.')}
          />
          <Switch
            aria-label={t('Agents on all hosts')}
            checked={agentsOnEverywhere(reachable, hosts ?? [])}
            disabled={!hosts}
            onCheckedChange={(on) => setEverywhere((current) => ({ on, seq: current.seq + 1 }))}
          />
        </SettingsRow>
      )}
      {unlisted.length > 0 && (
        <>
          <SettingsSectionHead
            title={t('Hosts added for agents')}
            help={t(
              'Agents here can start threads on these hosts. They were added with ramu hosts add, so they have no row under Hosts you use.',
            )}
          />
          <SettingsCardList>
            {unlisted.map((host) => (
              <SettingsCard
                key={host.id}
                title={host.name}
                meta={t('{0} · this computer is device {1} there', { 0: host.address, 1: host.deviceId })}
                actions={
                  <Button
                    variant="secondary"
                    className="bg-fill hover:bg-fill-hover"
                    onClick={() => setForgetting(host)}
                  >
                    {t('Forget')}
                  </Button>
                }
              />
            ))}
          </SettingsCardList>
        </>
      )}
      <AccountHostLinks hosts={hosts} onHosts={setHosts} onForget={setForgetting} />
      {status && onStatus && incoming.length > 0 && <IncomingHosts devices={incoming} onStatus={onStatus} />}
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
              notifyError(errorText(error), t('Agents')),
            )
          }}
        >
          <p>
            {t(
              'Agents here stop using it. Threads already started there keep running. Revoke device {0} on that host to end the pairing there too.',
              { 0: forgetting.deviceId },
            )}
          </p>
        </ConfirmDialog>
      )}
    </AccessSection>
  )
}

/**
 * Computers whose agents may start threads here: one added with a code (`ramu hosts add`), which Remove ends, and each
 * paired computer, with its Agents permission set right here beside the access its threads get.
 */
function IncomingHosts({ devices, onStatus }: { devices: NetworkDevice[]; onStatus: (status: NetworkStatus) => void }) {
  const settingsInvoke = useSettingsInvoke()
  const [removing, setRemoving] = useState<NetworkDevice | null>(null)
  const change: PermissionInvoke = async (method, ...args) => {
    try {
      onStatus(
        await (settingsInvoke as (method: string, ...args: unknown[]) => Promise<NetworkStatus>)(method, ...args),
      )
    } catch (error) {
      notifyError(errorText(error), t('Devices & access'))
    }
  }
  return (
    <>
      <SettingsSectionHead
        title={t('Other hosts’ agents here')}
        help={t(
          'Whether each computer’s agents may start threads on this one. Threads they start never get more access than you allow, whatever they ask for.',
        )}
      />
      <SettingsCardList>
        {devices.map((device) => {
          const ceiling = device.agentHost ?? { id: device.id, maxAccess: device.maxAccess ?? 'edits' }
          return (
            <SettingsCard
              key={device.id}
              title={device.name}
              meta={
                device.kind === 'host'
                  ? t('Linked host: starts and follows threads only · last seen {0}', {
                      0: device.lastSeenAt ? timeAgo(device.lastSeenAt) : t('never'),
                    })
                  : device.agentHost
                    ? t('Its agents are linked here')
                    : t('Its agents are not linked here')
              }
              actions={
                device.kind === 'host' ? (
                  <Button variant="secondary" size="sm" onClick={() => setRemoving(device)}>
                    {t('Remove')}
                  </Button>
                ) : undefined
              }
            >
              {device.kind !== 'host' && <AgentsPermissionLine device={device} invoke={change} />}
              {(device.kind === 'host' || device.agentHost) && (
                <div className={SETTINGS_CARD_LINE}>
                  <span className="min-w-0 flex-1 truncate text-control">{t('Most access for its threads')}</span>
                  <HostCeiling deviceId={ceiling.id} value={ceiling.maxAccess} invoke={change} />
                </div>
              )}
            </SettingsCard>
          )
        })}
      </SettingsCardList>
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
    </>
  )
}
