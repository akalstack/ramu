import { PROJECT_TILE_COLORS } from '@ramu/shared/projectIcon'
import { loginBadge, threadLogin, type LoginBadge as Badge } from '@ramu/shared/providers/loginBadge'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentSettings } from '@ramu/shared/types'
import { cn } from 'cn'
import { useResolvedAppearance } from '../appearance'
import { t, useLanguage } from '../i18n'
import { useAppSettings } from '../settings/AppSettings'
import { useAccountNamesShown, useAccountLabel } from '../settings/accountNames'
import { useAccountLogins } from '../settings/Usage'

/**
 * Which of a provider's logins something runs on, as a small round letter in the login's own color. Only drawn where
 * the provider has several logins on. `name` is its tooltip and what a screen reader hears; without one it is only
 * decoration, beside a name already written out.
 */
export function LoginBadge({
  badge,
  name,
  size = 14,
  className,
}: {
  badge: Badge
  name?: string
  size?: number
  className?: string
}) {
  useLanguage()
  const appearance = useResolvedAppearance()
  const colors = PROJECT_TILE_COLORS[badge.color]![appearance === 'light' ? 'light' : 'dark']
  const label = name ? t('Account · {0}', { 0: name }) : undefined
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true })}
      data-login-badge
      className={cn(
        'inline-flex flex-none items-center justify-center rounded-full leading-none font-semibold select-none',
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(8, Math.round(size * 0.6)),
        background: colors.background,
        color: colors.foreground,
      }}
    >
      {badge.letter}
    </span>
  )
}

/**
 * The badge of the login a thread runs on now, from its own settings, so a thread moved to another login mid-way
 * shows the new one. Null with one login on, or a host that tells nothing about its logins.
 */
export function useThreadLoginBadge(settings: Pick<AgentSettings, 'provider' | 'accountId'> | undefined) {
  const config = useAppSettings().preferences.providerBinaries
  const id = settings ? threadLogin(config, settings.provider, settings.accountId) : null
  const logins = useAccountLogins(!!id)
  // Named as the model picker names it, so the letter and its name match the picker's on the same screen.
  const shown = useAccountNamesShown('picker')
  const label = useAccountLabel('picker')
  if (!settings || !id) return null
  const login = logins[settings.provider]?.[id]
  return {
    badge: loginBadge(config, settings.provider, id, login, shown),
    name: label(settings.provider, id, login) ?? providerName(settings.provider),
  }
}
