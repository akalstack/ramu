import { useEffect, useState } from 'react'
import type { ListedHostInfo } from '@ramu/shared/account'
import type { AgentHostSummary } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../../chat/Notifications'
import { invoke } from '../../ipc'
import { t } from '../../i18n'
import { errorText } from '../../lib/errors'
import { linkedForListing } from '../agentHostLinks'
import { SettingsCard, SettingsCardList, SettingsSectionHead } from '../cards'

/**
 * Hosts listed in this host's Ramu account, which agents here can use without a code once linked. The other host
 * decides: it links only with **Let agents on my account's hosts start threads here** turned on there.
 */
export function AccountHostLinks({
  hosts,
  onHosts,
  onForget,
}: {
  hosts: AgentHostSummary[] | null
  onHosts: (hosts: AgentHostSummary[]) => void
  onForget: (host: AgentHostSummary) => void
}) {
  const [listed, setListed] = useState<ListedHostInfo[]>([])
  const [linking, setLinking] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('account.hosts').then(
      (next) => alive && setListed(next),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [])
  if (!listed.length || !hosts) return null
  const link = (host: ListedHostInfo) => {
    setLinking(host.id)
    void invoke('network.linkAccountHost', host.id)
      .then(onHosts, (error) => notifyError(errorText(error), t('Agents')))
      .finally(() => setLinking(null))
  }
  return (
    <>
      <SettingsSectionHead
        title={t('Hosts on your Ramu account')}
        help={t(
          'Link one so agents here can start threads on it, with no code. That host must turn on “Let agents on my account’s hosts start threads here”.',
        )}
      />
      <SettingsCardList>
        {listed.map((host) => {
          const linked = linkedForListing(host, hosts)
          return (
            <SettingsCard
              key={host.id}
              title={host.name}
              meta={linked ? t('Linked') : t('Not linked')}
              actions={
                linked?.listedId === host.id ? (
                  <Button variant="secondary" className="bg-fill hover:bg-fill-hover" onClick={() => onForget(linked)}>
                    {t('Forget')}
                  </Button>
                ) : linked ? undefined : (
                  <Button variant="secondary" disabled={linking !== null} onClick={() => link(host)}>
                    {linking === host.id ? t('Linking…') : t('Link')}
                  </Button>
                )
              }
            />
          )
        })}
      </SettingsCardList>
    </>
  )
}
