import { ChevronRight, UserRound } from '../icons'
import {
  AGENT_PROVIDERS,
  accountName,
  providerAccountOrder,
  providerName,
  startingAccountId,
} from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { loginUsage, loginUsageLine } from '@ramu/shared/providers/loginUsage'
import { useTheme } from '../theme'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Row, T } from './ui'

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
}: {
  computerId: string
  provider: AgentProvider
  /** The thread's model: a model-specific window, such as Claude's Opus weekly limit, counts only for it. */
  model: string
  accountId?: string
  onPick: (accountId: string) => void
}) {
  const store = useStore()
  const say = useSay()
  const config = store.appPreferences[computerId]?.providerBinaries
  const order = providerAccountOrder(config, provider)
  const several = order.length > 1
  const logins = useAccountLogins([computerId], several)[computerId]?.[provider] ?? {}
  const readings = useAccountUsage(computerId, several)
  if (!several) return null
  const running = startingAccountId(config, provider, accountId)
  const selected = order.includes(running) ? running : order[0]
  const name = (id: string) => accountName(config, provider, id, logins[id], say)
  return (
    <SheetGroup
      title={say('{0} account', { '0': providerName(provider) })}
      footer={say('At a usage limit, Ramu switches only to a login with an API key, never to another subscription.')}
    >
      {order.map((id) => (
        <SheetOption
          key={id}
          icon={UserRound}
          title={name(id)}
          help={loginUsageLine(loginUsage(readings, provider, id, model), store.language)}
          selected={id === selected}
          onPress={() => {
            if (id !== selected) onPick(id)
          }}
        />
      ))}
    </SheetGroup>
  )
}

/**
 * The login the model runs on, as one row that opens the list of them. Shown once any provider has several, whichever
 * model is selected, so selecting another never moves the list under it; with only one there is nothing to open.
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
  const shown = AGENT_PROVIDERS.some((id) => providerAccountOrder(config, id).length > 1)
  const logins = useAccountLogins([computerId], shown)[computerId]?.[provider] ?? {}
  if (!shown) return null
  const running = startingAccountId(config, provider, accountId)
  const selected = order.includes(running) ? running : order[0]!
  const name = accountName(config, provider, selected, logins[selected], say)
  return (
    <Row accessibilityLabel={`${say('Account')}: ${name}`} onPress={several ? onPress : undefined}>
      <T>{say('Account')}</T>
      <T tone="muted" numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
        {name}
      </T>
      {several ? <ChevronRight size={15} color={c.placeholder} /> : null}
    </Row>
  )
}
