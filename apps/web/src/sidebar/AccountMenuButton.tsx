import { Blocks, ChartColumn, Puzzle, Settings } from '@/icons'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { AccountAvatar, useOwnAccount } from '../settings/AccountProfile'
import type { SettingsSection } from '../settings/SettingsPage'

/**
 * The foot of the rail: Settings, and the Usage page beside it. Signed in, it is the account's picture
 * with a small gear on its corner, so who is signed in stays visible and the account lives at the top of Settings;
 * signed out it is the gear, since the account is optional.
 */
export function AccountMenuButton({ onOpen }: { onOpen: (section: SettingsSection) => void }) {
  useLanguage()
  const account = useOwnAccount()
  const user = account?.signedIn ? account.user : null
  const item = (icon: React.ReactNode, label: string, keys?: string) => (
    <span className="flex w-full items-center gap-2">
      {icon}
      {label}
      {keys && <span className="ml-auto pl-4 text-caption text-muted-foreground">{formatKeys(keys)}</span>}
    </span>
  )
  return (
    <Menu
      standard
      label={t('Settings')}
      align="start"
      header={
        user && (
          <div className="truncate px-2 pt-1.5 pb-1 text-caption text-muted-foreground">{user.name || user.email}</div>
        )
      }
      className="size-10 flex-none justify-center border-transparent bg-transparent p-0 text-muted-foreground hover:bg-hover hover:text-foreground"
      items={[
        {
          key: 'settings',
          label: item(<Settings size={14} />, t('Settings…'), 'mod+,'),
          onSelect: () => onOpen('appearance'),
        },
        {
          key: 'usage',
          label: item(<ChartColumn size={14} />, t('Usage'), 'mod+shift+u'),
          onSelect: () => onOpen('usage'),
        },
        { key: 'connectors', label: item(<Blocks size={14} />, t('Connectors')), onSelect: () => onOpen('connectors') },
        { key: 'plugins', label: item(<Puzzle size={14} />, t('Plugins')), onSelect: () => onOpen('plugins') },
      ]}
      icon={
        user ? (
          <span className="relative flex">
            <AccountAvatar user={user} size={28} />
            <span
              aria-hidden="true"
              data-gear-badge=""
              className="absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-muted text-foreground ring-2 ring-(--sidebar)"
            >
              <Settings size={9} strokeWidth={2.5} />
            </span>
          </span>
        ) : (
          <Settings size={20} />
        )
      }
    />
  )
}
