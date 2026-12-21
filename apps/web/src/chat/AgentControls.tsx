import { t, useLanguage } from '../i18n'
import { ChevronDown } from '@/icons'
import { accessModeIcon } from './AccessLevel'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import type { AgentProvider, AgentSettings } from '@ramu/shared/types'
import { ModelBar } from '../models/ModelBar'
import { ReportShownModel } from '../models/shownModel'
import { Menu } from '../Menu'

const asksInAuto = (provider?: AgentProvider) => provider === 'antigravity'
export const accessName = (access: AgentSettings['access'], provider?: AgentProvider) =>
  t(access === 'auto' && asksInAuto(provider) ? 'Auto (rules)' : ACCESS_LABELS[access])
/** Each access mode with what it lets agents do, as the composer's menu and setup offer them. */
export const accessModes = [
  {
    key: 'edits',
    label: 'Allow edits',
    description: 'Edits files on its own. Asks before every command.',
    Icon: accessModeIcon.edits,
  },
  {
    key: 'auto',
    label: 'Auto',
    description: 'Handles routine steps on its own where the provider can tell them apart. Asks before anything else.',
    Icon: accessModeIcon.auto,
  },
  {
    key: 'full',
    label: 'Full access',
    description: 'Edits and runs commands without stopping to ask.',
    Icon: accessModeIcon.full,
  },
] as const

export { providerName } from '@ramu/shared/providers/providers'
export function AgentControls({
  settings,
  current,
  onChange,
  disabled = false,
  running = false,
  showAccess = true,
  trailing,
  loginPending = false,
  showLogin = true,
}: {
  settings: AgentSettings
  current?: AgentSettings
  onChange: (s: AgentSettings) => void
  disabled?: boolean
  running?: boolean
  showAccess?: boolean
  trailing?: React.ReactNode
  /** The thread has not started yet; see `ModelBar`. */
  loginPending?: boolean
  /** Off where the login is set up beside these controls instead; see `LoginPicker`. */
  showLogin?: boolean
}) {
  useLanguage()
  // A login belongs to one provider: another provider starts on its own first login.
  const changeModel = (next: AgentSettings) => {
    if (next.provider === settings.provider || next.accountId === undefined) return onChange(next)
    const { accountId: _previous, ...rest } = next
    onChange(rest)
  }
  return (
    <div className="agent-controls flex items-center flex-wrap gap-[4px_8px] w-full min-w-0">
      <ModelBar
        settings={settings}
        current={current}
        onChange={changeModel}
        disabled={disabled}
        running={running}
        loginPending={loginPending}
        showLogin={showLogin}
      />
      <ReportShownModel settings={settings} />
      <div className="agent-control-options [&_.control-btn]:min-h-7 [&_.control-btn]:text-control flex items-center flex-wrap gap-[4px_8px]">
        {showAccess && <AccessMenu settings={settings} onChange={onChange} disabled={disabled} />}
      </div>
      {trailing}
    </div>
  )
}

/** The access a thread runs with, as a menu that says what each mode lets agents do. */
export function AccessMenu({
  settings,
  onChange,
  disabled = false,
}: {
  settings: AgentSettings
  onChange: (s: AgentSettings) => void
  disabled?: boolean
}) {
  useLanguage()
  const CurrentMode = accessModes.find((mode) => mode.key === settings.access)?.Icon ?? accessModes[2].Icon
  return (
    <Menu
      standard
      label={t('Access mode')}
      className="control-btn h-8 gap-2 px-2 text-sm"
      menuClassName="access-menu w-[380px] max-w-[calc(100vw_-_16px)]"
      disabled={disabled}
      icon={
        <>
          <CurrentMode size={14} />
          {accessName(settings.access, settings.provider)}
          <ChevronDown size={12} />
        </>
      }
      items={accessModes.map(({ key, label, description, Icon }) => ({
        key,
        selected: settings.access === key,
        label: (
          <span className="access-option [.access-menu_&]:block [.access-menu_&]:flex-1 [.access-menu_&]:min-w-0 [.access-menu_&]:max-w-[none] [.access-menu_&]:pr-7 [.access-menu_&_.block]:max-w-[none] [.access-menu_&_.block]:w-auto [.access-menu_&_.block]:m-[2px_0_0] [.access-menu_&_.block]:pl-0 [.access-menu_&_.block]:whitespace-normal [.access-menu_&_.muted]:max-w-[none] [.access-menu_&_.muted]:w-auto [.access-menu_&_.muted]:m-[2px_0_0] [.access-menu_&_.muted]:pl-0 [.access-menu_&_.muted]:whitespace-normal flex flex-col gap-[3px] w-full">
            <span className="access-option-title flex items-center gap-2 text-[length:var(--ui-font-size)]">
              <Icon size={16} />
              {key === 'auto' ? accessName('auto', settings.provider) : t(label)}
            </span>
            <span className="muted text-muted-foreground block block">
              {t(
                key === 'auto' && asksInAuto(settings.provider)
                  ? 'Edits run automatically. Read-only command rules skip routine prompts. Other commands ask.'
                  : key === 'auto' && settings.provider === 'opencode'
                    ? 'Approves permission requests automatically. OpenCode deny rules still apply.'
                    : key === 'full' && settings.provider === 'opencode'
                      ? 'Runs without asking, even past your OpenCode rules.'
                      : description,
              )}
            </span>
          </span>
        ),
        onSelect: () => onChange({ ...settings, access: key }),
      }))}
    />
  )
}
