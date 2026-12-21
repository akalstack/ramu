import { loginBadge } from '@ramu/shared/providers/loginBadge'
import { loginChoices } from '@ramu/shared/providers/loginChoices'
import { providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { currentLanguage, t, useLanguage } from '../i18n'
import { Dropdown } from '../Menu'
import { useAccountLabel, useAccountNamesShown } from '../settings/accountNames'
import { useAppSettings } from '../settings/AppSettings'
import { useModelLimits } from '../settings/modelLimits'
import { useAccountLogins, useAccountUsage } from '../settings/Usage'
import { LoginBadge } from './LoginBadge'

/**
 * Which login a model runs on, wherever a model is set up: any login, chosen by Ramu, or one of the provider's, each
 * with its room. Draws nothing while there is one login. The composer's Account row is something else: the login a chat
 * is on now.
 */
export function LoginPicker({
  label,
  heading,
  provider,
  model,
  accountId,
  onChange,
  taken,
  disabled,
  className,
}: {
  label: string
  /** Written above the picker, where the fields beside it have theirs. */
  heading?: string
  provider: AgentProvider
  model: string
  accountId: string | undefined
  /** Undefined is any login. */
  onChange: (accountId: string | undefined) => void
  /** For a row of the fallback order; see `loginChoices`. */
  taken?: (accountId: string | undefined) => boolean
  disabled?: boolean
  className?: string
}) {
  useLanguage()
  const config = useAppSettings().preferences.providerBinaries
  const wanted = !!accountId || providerAccountOrder(config, provider).length > 1
  const logins = useAccountLogins(wanted)[provider] ?? {}
  const readings = useAccountUsage(wanted)
  const accountLabel = useAccountLabel('picker')
  const shown = useAccountNamesShown('picker')
  const { resolve } = useModelLimits()
  const picker = loginChoices({
    config,
    provider,
    model: resolve(provider, model),
    accountId,
    logins,
    readings,
    name: (id) => accountLabel(provider, id, logins[id]) ?? providerName(provider),
    language: currentLanguage(),
    taken,
  })
  if (!picker) return null
  const chosen = picker.choices.find((choice) => choice.id === picker.selected)
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-1.5 [&_.dropdown-trigger]:w-full [&_.dropdown-trigger]:min-w-0',
        className,
      )}
    >
      {heading && <span className="pt-[3px] text-caption text-muted-foreground">{heading}</span>}
      <Dropdown
        label={label}
        // The choices are the host's logins, whatever the setting around them stores.
        keepOptions
        icon={
          chosen && chosen.state !== 'any' && chosen.state !== 'removed' ? (
            <LoginBadge badge={loginBadge(config, provider, chosen.id, logins[chosen.id], shown)} size={14} />
          ) : null
        }
        value={picker.selected}
        disabled={disabled}
        options={picker.choices.map((choice) => ({
          value: choice.id,
          label: choice.label,
          note: choice.note,
          disabled: choice.disabled,
        }))}
        onChange={(id) => onChange(id || undefined)}
      />
      {picker.problem && (
        <span className="flex flex-wrap items-center gap-x-2 text-caption text-need">
          {picker.problem}
          {!picker.choices[0]!.disabled && (
            <Button
              variant="link"
              size="xs"
              className="h-auto p-0"
              disabled={disabled}
              onClick={() => onChange(undefined)}
            >
              {t('Use any login')}
            </Button>
          )}
        </span>
      )}
    </div>
  )
}
