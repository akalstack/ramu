import { useState } from 'react'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import {
  PROVIDER_SWITCH_LABELS,
  TASK_SIZE_LABELS,
  startedThreadRules,
  switchAllowedProvider,
} from '@ramu/shared/startedThreads'
import type { AgentProvider, AppPreferences, ProviderSwitch, StartedThreadRules, TaskSize } from '@ramu/shared/types'
import { SettingsAdvanced, SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Switch } from '@/components/ui/switch'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { useWorkspace } from '../workspace/workspace'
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
 * providers, never onto a paid login, and a project kept on one provider.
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
      <ProjectProvider draft={draft} onChange={onChange} />
      <SettingsAdvanced>
        <AllowedProviders rules={rules} set={set} />
        <ToggleRow
          draft={draft}
          onChange={onChange}
          busy={false}
          setting="neverPaidOverage"
          title="Never move threads onto a paid login"
          description="Threads won’t move to an API-key login that bills per token."
        />
      </SettingsAdvanced>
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
    <SettingsRow setting="startedThreads.providers" className="items-start">
      <SettingsLabel
        title={t('Providers for started threads')}
        help={t(
          'When an agent starts a thread, it can use only the providers switched on here. Ramu refuses a model from any other provider.',
        )}
      />
      <div className="flex flex-col gap-2">
        {AGENT_PROVIDERS.map((provider) => {
          const on = !rules.providers.length || rules.providers.includes(provider)
          return (
            <label key={provider} className="flex items-center justify-end gap-2">
              <span>{providerName(provider)}</span>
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

/** Keeps a project's threads on one provider, for a project whose work must stay with one company or plan. */
function ProjectProvider({ draft, onChange }: { draft: AppPreferences; onChange: DraftSetter }) {
  const projects = useWorkspace().projects
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const chosen = draft.projectProviders?.[projectId] ?? ''
  const choose = (provider: string) => {
    const all = { ...draft.projectProviders }
    if (provider) all[projectId] = provider as AgentProvider
    else delete all[projectId]
    onChange({ ...draft, projectProviders: all })
  }
  if (!projects.length) return null
  return (
    <SettingsRow setting="projectProviders">
      <SettingsLabel
        title={t("Provider for a project's threads")}
        help={t(
          'When an agent starts a thread in this project, it runs only on this provider, even when others have more room. Any provider lets Ramu pick by task size and room.',
        )}
      />
      <div className="flex flex-wrap gap-2">
        <Dropdown
          label={t('Project')}
          value={projectId}
          options={projects.map((project) => ({ value: project.id, label: project.name }))}
          onChange={setProjectId}
        />
        <Dropdown
          label={t("Provider for a project's threads")}
          value={chosen}
          options={[
            { value: '', label: t('Any provider') },
            ...AGENT_PROVIDERS.map((provider) => ({ value: provider, label: providerName(provider) })),
          ]}
          onChange={choose}
        />
      </div>
    </SettingsRow>
  )
}
