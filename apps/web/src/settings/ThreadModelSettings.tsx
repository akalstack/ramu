import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import {
  PROVIDER_SWITCH_LABELS,
  TASK_SIZE_LABELS,
  startedThreadRules,
  switchAllowedProvider,
} from '@ramu/shared/startedThreads'
import type { AppPreferences, ProviderSwitch, StartedThreadRules, TaskSize } from '@ramu/shared/types'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { ProviderIcon } from '../models/ProviderIcon'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { type DraftSetter } from './constants'
import { ModelChoice } from './ModelChoice'
import { OrchestrationModels } from './OrchestrationModels'
import { ToggleRow } from './ToggleRow'

const SIZES: TaskSize[] = ['strong', 'mid', 'small']
const SIZE_HELP: Record<TaskSize, string> = {
  strong: 'The model and effort for large tasks. Automatic picks the strongest model on a provider with room.',
  mid: 'The model and effort for routine changes. Automatic picks a mid-tier model on a provider with room.',
  small: 'The model and effort for small tasks. Automatic picks a small model on a provider with room.',
}
const SWITCHES: ProviderSwitch[] = ['room', 'limit', 'never']

/**
 * Settings › Models › Models for started threads: the person's rules for the threads agents start, which the host
 * enforces in thread_start: the providers they may run on, a model for each task size or Automatic, when to switch
 * providers and never onto a paid login.
 */
export function ThreadModelSettings({ draft, onChange }: { draft: AppPreferences; onChange: DraftSetter }) {
  const rules = startedThreadRules(draft)
  const set = (patch: Partial<StartedThreadRules>) => {
    const next = { ...rules, ...patch }
    // Older clients read Balance across providers, which only the room rule turns on.
    onChange({ ...draft, startedThreads: next, balanceProviders: next.switchProviders === 'room' })
  }
  return (
    <div className="settings-form flex flex-col gap-0 mt-8">
      <SettingsGroupTitle>{t('Models for started threads')}</SettingsGroupTitle>
      <p className="muted text-muted-foreground small text-caption">
        {t(
          'Rules for the threads agents start with thread_start. The host enforces them: a model from a provider you do not allow is refused.',
        )}
      </p>
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="modelPerTask"
        title="Pick a model for each thread's task"
        description="Threads an agent starts without naming a model run on one sized to their task: the strongest for design, security and debugging, a mid-tier model for routine changes, a small one for renames, docs and lookups. The start card says which."
      />
      {draft.modelPerTask &&
        SIZES.map((size) => (
          <SettingsRow key={size} setting={`startedThreads.${size}`}>
            <SettingsLabel title={t(TASK_SIZE_LABELS[size])} help={t(SIZE_HELP[size])} />
            <ModelChoice
              label={t(TASK_SIZE_LABELS[size])}
              emptyLabel={t('Automatic')}
              value={rules[size]}
              onChange={(value) =>
                set({
                  [size]:
                    value && !('use' in value)
                      ? {
                          provider: value.provider,
                          model: value.model,
                          effort: value.effort,
                          ...(value.accountId ? { accountId: value.accountId } : {}),
                        }
                      : null,
                })
              }
            />
          </SettingsRow>
        ))}
      {draft.modelPerTask && <OrchestrationModels draft={draft} rules={rules} set={set} />}
      <SettingsRow setting="startedThreads.switchProviders">
        <SettingsLabel
          title={t('Switch providers')}
          help={t(
            'Whether a started thread may move to another allowed provider: when another has more room left before its reset, only when one is at its limit, or never.',
          )}
        />
        <Dropdown
          label={t('Switch providers')}
          value={rules.switchProviders}
          options={SWITCHES.map((value) => ({ value, label: t(PROVIDER_SWITCH_LABELS[value]) }))}
          onChange={(value) => set({ switchProviders: value as ProviderSwitch })}
        />
      </SettingsRow>
      <AllowedProviders rules={rules} set={set} />
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="neverPaidOverage"
        title="Never move threads onto a paid login"
        description="Threads won’t move to an API-key login that bills per token."
      />
    </div>
  )
}

/** One switch per provider; all on allows every signed-in provider, including ones added later. */
function AllowedProviders({
  rules,
  set,
}: {
  rules: StartedThreadRules
  set: (patch: Partial<StartedThreadRules>) => void
}) {
  return (
    <SettingsRow setting="startedThreads.providers" className="settings-stack">
      <SettingsLabel
        title={t('Providers for started threads')}
        help={t(
          'When an agent starts a thread, it can use only the providers switched on here. Ramu refuses a model from any other provider.',
        )}
      />
      <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2" role="group">
        {AGENT_PROVIDERS.map((provider) => {
          const on = !rules.providers.length || rules.providers.includes(provider)
          return (
            <label
              key={provider}
              className="flex min-h-9 w-full flex-row! cursor-default items-center gap-2 rounded-(--radius-row) bg-hover px-3 py-1.5 text-control"
            >
              <ProviderIcon provider={provider} size={15} />
              <span className="min-w-0 flex-1 truncate">{providerName(provider)}</span>
              <Switch
                aria-label={providerName(provider)}
                checked={on}
                onCheckedChange={(checked) =>
                  set({ providers: switchAllowedProvider(rules.providers, AGENT_PROVIDERS, provider, checked) })
                }
              />
            </label>
          )
        })}
      </div>
    </SettingsRow>
  )
}
