import type { ReactNode } from 'react'
import { otherLogins, type OtherLogin } from '@ramu/shared/providers/otherLogins'
import type { AgentSettings } from '@ramu/shared/types'
import { ChevronDown } from '@/icons'
import { currentLanguage, t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useLoginChoices } from './AccountPicker'
import { LoginBadge } from './LoginBadge'

/**
 * The other logins of the provider a chat at its limit runs on, read from what the window holds; null when there is
 * nothing to choose, or without `on`.
 */
export function useOtherLogins(on: Pick<AgentSettings, 'provider' | 'model' | 'accountId'> | null) {
  const choices = useLoginChoices(on ?? { provider: 'claude-code', model: '' }, false, !!on)
  if (!on || !choices) return null
  const list = otherLogins(choices.order, choices.current, choices.usage, choices.signedOut, currentLanguage())
  return list.length ? { list, name: choices.name, badge: choices.badge } : null
}
export type OtherLogins = NonNullable<ReturnType<typeof useOtherLogins>>

/**
 * The button of a usage limit line with an arrow that opens the provider's other logins. The menu only lists them: Ramu
 * never goes to another subscription login unless the person presses it here. `main` is what one press does; without it
 * the whole button opens the menu.
 */
export function LoginMenu({
  logins,
  main,
  disabled = false,
  onPick,
  onOtherModel,
}: {
  logins: OtherLogins
  main?: ReactNode
  disabled?: boolean
  onPick: (accountId: string) => void
  onOtherModel: () => void
}) {
  useLanguage()
  const { id: host } = useHost()
  const entry = ({ id, state, line }: OtherLogin): MenuEntry => ({
    key: id,
    label: (
      <>
        <LoginBadge badge={logins.badge(id)} size={16} />
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span className="block truncate">{logins.name(id)}</span>
          <span className="whitespace-normal text-caption leading-4 text-muted-foreground">{line}</span>
        </span>
        {state === 'signed-out' && <span className="flex-none text-caption">{t('Sign in')}</span>}
      </>
    ),
    onSelect: () =>
      state === 'signed-out'
        ? window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'providers', host } }))
        : onPick(id),
  })
  const menu = (
    <Menu
      variant={main ? 'secondary' : 'default'}
      label={main ? t('Choose another login') : t('Switch login')}
      disabled={disabled}
      align="end"
      menuClassName="w-[260px]"
      className={
        main
          ? 'h-6 min-h-6 w-6 flex-none rounded-l-none p-0'
          : 'h-6 min-h-6 min-w-0 max-w-full gap-1 px-2 py-0 text-caption'
      }
      icon={
        <>
          {!main && <span className="truncate">{t('Switch login')}</span>}
          <ChevronDown size={12} aria-hidden="true" />
        </>
      }
      items={() => [
        ...logins.list.map(entry),
        { key: 'sep', separator: true as const },
        { key: 'model', label: t('Other model…'), onSelect: onOtherModel },
        { key: 'wait', label: t('Keep waiting') },
      ]}
    />
  )
  if (!main) return menu
  return (
    <span className="flex min-w-0 max-w-full items-stretch gap-px [&>button:first-child]:rounded-r-none">
      {main}
      {menu}
    </span>
  )
}
