import { Check, ChevronRight } from '@/icons'
import { providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import { accountUsageBar, accountUsageLine, loginUsage } from '@ramu/shared/providers/loginUsage'
import { loginBadge, threadLogin } from '@ramu/shared/providers/loginBadge'
import type { AgentSettings } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { MarkedBar } from '@/components/meter'
import { currentLanguage, t, useLanguage } from '../i18n'
import { MenuItems, type MenuEntry } from '../Menu'
import { useAppSettings } from '../settings/AppSettings'
import { toneBar, useAccountLogins, useAccountUsage } from '../settings/Usage'
import { showUsage } from '../usage/showUsage'
import { useModelLimits } from '../settings/modelLimits'
import { AccountNamesToggle, useAccountLabel, useAccountNamesShown } from '../settings/accountNames'
import { LoginBadge } from './LoginBadge'

/**
 * The provider's logins for the model panel: each one's name and how much room it has for this model. Null when the
 * provider has a single login, since there is nothing to choose.
 */
/**
 * The provider's logins for a picker, with the one the thread runs on. `pending`: the thread has not started, so a
 * login it does not name is chosen when it starts and none is marked as its own.
 */
export function useLoginChoices(
  settings: Pick<AgentSettings, 'provider' | 'model' | 'accountId'>,
  pending = false,
  enabled = true,
) {
  const { preferences } = useAppSettings()
  const config = preferences.providerBinaries
  const order = providerAccountOrder(config, settings.provider)
  const several = enabled && order.length > 1
  const logins = useAccountLogins(several)[settings.provider] ?? {}
  const readings = useAccountUsage(several)
  const label = useAccountLabel('picker')
  const shown = useAccountNamesShown('picker')
  const { resolve } = useModelLimits()
  const current = threadLogin(config, settings.provider, settings.accountId)
  if (!current) return null
  const model = resolve(settings.provider, settings.model)
  const usage = (id: string) => loginUsage(readings, settings.provider, id, model)
  return {
    order,
    current,
    undecided: pending && !settings.accountId,
    // Several logins are on, so the picker always has a name for each: the label, the email or its place.
    name: (id: string) => label(settings.provider, id, logins[id]) ?? providerName(settings.provider),
    badge: (id: string) => loginBadge(config, settings.provider, id, logins[id], shown),
    usage,
    signedOut: (id: string) => !!logins[id]?.signedOut,
    line: (id: string) => accountUsageLine(usage(id), currentLanguage()),
  }
}
type LoginChoices = NonNullable<ReturnType<typeof useLoginChoices>>

/**
 * The model panel's account row: which login the thread runs on, and whether it is at a limit. At a limit Ramu moves on
 * only to a login billed through an API key, so switching subscriptions is always the person's choice, made here.
 */
export function AccountRow({
  choices,
  disabled,
  onOpen,
}: {
  choices: LoginChoices
  disabled: boolean
  onOpen: () => void
}) {
  useLanguage()
  const { current } = choices
  const limited = choices.usage(current)?.limited
  const name = choices.undecided ? t('Login chosen when it starts') : choices.name(current)
  const line = choices.undecided ? undefined : choices.line(current)
  return (
    <Button
      variant="ghost"
      disabled={disabled}
      className="h-auto min-h-9 w-full justify-start gap-2 px-2 py-1.5 text-left hover:bg-hover"
      aria-label={[t('Account · {0}', { 0: name }), line].filter(Boolean).join(' · ')}
      onClick={onOpen}
    >
      {!choices.undecided && <LoginBadge badge={choices.badge(current)} size={16} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-control text-foreground">{name}</span>
        {line && (
          <span className={`whitespace-normal text-caption ${limited ? 'text-need' : 'text-muted-foreground'}`}>
            {line}
          </span>
        )}
      </span>
      <ChevronRight size={13} className="flex-none text-muted-foreground" />
    </Button>
  )
}

/** Every login of the provider, each with its room, so a person does not pick one that is also at its limit. */
export function AccountList({
  settings,
  choices,
  onChange,
  onDone,
}: {
  settings: AgentSettings
  choices: LoginChoices
  onChange: (settings: AgentSettings) => void
  onDone: () => void
}) {
  useLanguage()
  const items: MenuEntry[] = [
    ...choices.order
      // The logins at their limit come last, so the first one is a login with room.
      .toSorted((a, b) => Number(!!choices.usage(a)?.limited) - Number(!!choices.usage(b)?.limited))
      .map((id) => {
        const line = choices.line(id)
        const usage = choices.usage(id)
        const bar = accountUsageBar(usage, currentLanguage())
        return {
          key: id,
          selected: !choices.undecided && id === choices.current,
          label: (
            <>
              <LoginBadge badge={choices.badge(id)} size={16} />
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="block truncate">{choices.name(id)}</span>
                {line && (
                  // Not `block`: a menu item narrows that, and this line needs the width for its reset time.
                  <span
                    className={`whitespace-normal text-caption leading-4 ${usage?.limited ? 'text-need' : 'text-muted-foreground'}`}
                  >
                    {line}
                  </span>
                )}
                {bar?.markText && <span className="sr-only">{bar.markText}</span>}
                {bar && (
                  // The line, and the mark's text above, say the same in words.
                  <span aria-hidden="true" className="mt-1 mb-0.5 flex">
                    <MarkedBar
                      inline
                      value={bar.left}
                      mark={bar.mark}
                      title={bar.markText ?? undefined}
                      fillClassName={toneBar[bar.tone]}
                      className="h-[3px] max-w-none! flex-1"
                    />
                  </span>
                )}
              </span>
              {/* Every row keeps the mark's room, so the bars are the same length and compare at a glance. */}
              {!choices.undecided && (
                <span className="flex w-3.5 flex-none">{id === choices.current && <Check size={13} />}</span>
              )}
            </>
          ),
          onSelect: () => {
            if (choices.undecided || id !== choices.current) onChange({ ...settings, accountId: id })
          },
        }
      }),
    { key: 'sep', separator: true as const },
    { key: 'usage', label: t('Usage and limits'), onSelect: () => showUsage('limits') },
    {
      key: 'settings',
      label: t('Manage logins…'),
      onSelect: () => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'providers' } })),
    },
  ]
  return (
    <div role="menu" aria-label={t('{0} account', { '0': providerName(settings.provider) })}>
      <div className="flex items-center gap-2 p-[4px_4px_2px_7px]">
        <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">
          {t('{0} account', { '0': providerName(settings.provider) })}
        </span>
        <AccountNamesToggle place="picker" />
      </div>
      <MenuItems items={items} close={onDone} />
    </div>
  )
}
