import type { AgentProvider } from '@ramu/shared/types'
import { everyLogin, toggleLogin, type McpLoginChoice } from '@ramu/shared/mcpUse'
import { loginBadge } from '@ramu/shared/providers/loginBadge'
import { AGENT_PROVIDERS, providerAccountRows, providerName } from '@ramu/shared/providers/providers'
import { useSay } from '../i18n'
import { useAccountLabel, useAccountNamesShown } from '../runtime/accountNames'
import { useStore } from '../runtime/store'
import { useAccountLogins } from '../runtime/useAccountLogins'
import { AccountNamesToggle } from './AccountNamesToggle'
import { LoginBadge } from './LoginBadge'
import { SheetGroup, SheetOption } from './SheetOptions'

/** Who uses a server: its agents, and for each one with several logins all of them or only some. */
export interface McpUsersChoice {
  providers: AgentProvider[]
  logins?: McpLoginChoice
}

/**
 * Which agents use an MCP server and on which of their logins, as rows to tick in a sheet. All logins is the default and
 * includes ones added later.
 */
export function McpUsers({
  hostId,
  value,
  onChange,
  agentsLocked = false,
  loginChoice,
  disabled,
}: {
  hostId: string
  value: McpUsersChoice
  onChange: (value: McpUsersChoice) => void
  /** The agents come from a connector; their logins can still be chosen. */
  agentsLocked?: boolean
  /** Whether the host keeps a choice of logins per server; an older one does not. */
  loginChoice: boolean
  disabled: boolean
}) {
  const say = useSay()
  const config = useStore().appPreferences[hostId]?.providerBinaries
  const several = AGENT_PROVIDERS.filter(
    (provider) => loginChoice && value.providers.includes(provider) && providerAccountRows(config, provider).length > 1,
  )
  const signedIn = useAccountLogins([hostId], several.length > 0)[hostId]
  const label = useAccountLabel(hostId, 'picker')
  const shown = useAccountNamesShown('picker')
  return (
    <>
      <SheetGroup title={say('Agents')}>
        {AGENT_PROVIDERS.map((provider) => {
          const on = value.providers.includes(provider)
          const last = on && value.providers.length === 1
          return (
            <SheetOption
              key={provider}
              title={providerName(provider)}
              help={last ? say('At least one agent uses it') : undefined}
              selected={on}
              disabled={disabled || agentsLocked || last}
              onPress={() =>
                onChange({
                  ...value,
                  providers: AGENT_PROVIDERS.filter((entry) =>
                    entry === provider ? !on : value.providers.includes(entry),
                  ),
                })
              }
            />
          )
        })}
      </SheetGroup>
      {several.map((provider) => {
        const chosen = value.logins?.[provider]
        return (
          <SheetGroup
            key={provider}
            title={say('{0} logins', { 0: providerName(provider) })}
            right={<AccountNamesToggle place="picker" />}
          >
            <SheetOption
              title={say('All logins')}
              help={say('Logins you add later are included')}
              selected={!chosen}
              disabled={disabled}
              onPress={() => onChange({ ...value, logins: everyLogin(value.logins, provider) })}
            />
            {providerAccountRows(config, provider).map((id) => {
              const login = signedIn?.[provider]?.[id]
              const on = chosen?.includes(id) === true
              const last = on && chosen?.length === 1
              return (
                <SheetOption
                  key={id}
                  leading={<LoginBadge badge={loginBadge(config, provider, id, login, shown)} size={28} />}
                  title={label(provider, id, login) ?? providerName(provider)}
                  help={last ? say('At least one login uses it') : undefined}
                  selected={on}
                  disabled={disabled || last}
                  onPress={() => onChange({ ...value, logins: toggleLogin(value.logins, provider, id) })}
                />
              )
            })}
          </SheetGroup>
        )
      })}
    </>
  )
}
