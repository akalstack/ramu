import { useState } from 'react'
import { ChevronRight, Gauge } from '../icons'
import { providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { loginBadge, threadLogin } from '@ramu/shared/providers/loginBadge'
import { LoginBadge } from './LoginBadge'
import { AccountNamesToggle } from './AccountNamesToggle'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { loginUsage, loginUsageLine } from '@ramu/shared/providers/loginUsage'
import { useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Row, T } from './ui'
import { PickGroup } from './PickSheet'
import { PlanUsageSheet } from './PlanUsage'

/**
 * Which login of the provider the thread runs on, as on the desktop: in the model sheet, each with how much room it has
 * for this model, so a person does not pick one that is also at its limit. At a limit Ramu moves on only to a login
 * billed through an API key, never to another subscription. Shown only when the provider has more than one login on.
 */
export function AccountRows({
  computerId,
  provider,
  model,
  accountId,
  onPick,
  onLeave,
}: {
  computerId: string
  provider: AgentProvider
  /** The thread's model: a model-specific window, such as Claude's Opus weekly limit, counts only for it. */
  model: string
  accountId?: string
  onPick: (accountId: string) => void
  /** Plan usage led to another page, so the picker closes. */
  onLeave: () => void
}) {
  const store = useStore()
  const say = useSay()
  const config = store.appPreferences[computerId]?.providerBinaries
  const order = providerAccountOrder(config, provider)
  const several = order.length > 1
  const logins = useAccountLogins([computerId], several)[computerId]?.[provider] ?? {}
  const readings = useAccountUsage(computerId, several)
  const label = useAccountLabel(computerId, 'picker')
  const shown = useAccountNamesShown('picker')
  const [usageOpen, setUsageOpen] = useState(false)
  const selected = threadLogin(config, provider, accountId)
  if (!selected) return null
  // Several logins are on, so each has a name here: the label, the email or its place.
  const name = (id: string) => label(provider, id, logins[id]) ?? providerName(provider)
  // The logins at their limit come last, as on the desktop.
  const limited = (id: string) => Number(!!loginUsage(readings, provider, id, model)?.limited)
  const options = order
    .slice()
    .sort((a, b) => limited(a) - limited(b))
    .map((id) => (
      <SheetOption
        key={id}
        // No provider gives a picture of its login, so each shows its initial in its own color.
        leading={<LoginBadge badge={loginBadge(config, provider, id, logins[id], shown)} size={28} />}
        title={name(id)}
        help={loginUsageLine(loginUsage(readings, provider, id, model), store.language)}
        selected={id === selected}
        onPress={() => {
          if (id !== selected) onPick(id)
        }}
      />
    ))
  return (
    <>
      <PickGroup
        title={say('{0} account', { '0': providerName(provider) })}
        right={<AccountNamesToggle place="picker" />}
        footer={say('At a usage limit, Ramu switches only to a login with an API key, never to another subscription.')}
      >
        {options}
      </PickGroup>
      <SheetGroup>
        <SheetOption icon={Gauge} title={say('Plan usage')} onPress={() => setUsageOpen(true)} />
      </SheetGroup>
      <PlanUsageSheet
        hosts={[computerId]}
        open={usageOpen}
        onClose={() => setUsageOpen(false)}
        onLeave={onLeave}
        chosen={{ provider, accountId: selected }}
      />
    </>
  )
}

/**
 * The login the model runs on, as one row that opens the list of them. Shown only while the model's provider has
 * several logins on: with one there is nothing to choose or tell apart, as on the desktop.
 */
export function AccountRow({
  computerId,
  provider,
  accountId,
  onPress,
}: {
  computerId: string
  provider: AgentProvider
  accountId?: string
  onPress: () => void
}) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()
  const config = store.appPreferences[computerId]?.providerBinaries
  const order = providerAccountOrder(config, provider)
  const several = order.length > 1
  const logins = useAccountLogins([computerId], several)[computerId]?.[provider] ?? {}
  const label = useAccountLabel(computerId, 'picker')
  const shown = useAccountNamesShown('picker')
  const selected = threadLogin(config, provider, accountId)
  if (!selected) return null
  const name = label(provider, selected, logins[selected]) ?? providerName(provider)
  return (
    <Row accessibilityLabel={`${say('Account')}: ${name}`} onPress={onPress}>
      <T>{say('Account')}</T>
      <T tone="text2" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
        {name}
      </T>
      <LoginBadge badge={loginBadge(config, provider, selected, logins[selected], shown)} size={18} />
      <ChevronRight size={15} color={c.text3} />
    </Row>
  )
}
