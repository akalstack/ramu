import { useState } from 'react'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import type { AgentProvider, AppPreferences } from '@ramu/shared/types'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { t } from '../i18n'
import { Dropdown } from '../Menu'
import { useWorkspace } from '../workspace/workspace'
import { type DraftSetter } from './constants'
import { ToggleRow } from './ToggleRow'

/**
 * Settings › Models: which model a thread an agent starts runs on when the agent names none: sized to its task, on the
 * provider with room, never moved onto a paid login, and a project kept on one provider.
 */
export function ThreadModelSettings({ draft, onChange }: { draft: AppPreferences; onChange: DraftSetter }) {
  return (
    <div className="settings-form flex flex-col gap-0 mt-8">
      <SettingsGroupTitle>{t('Threads agents start')}</SettingsGroupTitle>
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="modelPerTask"
        title="Pick a model for each thread's task"
        description="Threads an agent starts without naming a model run on one sized to their task: the strongest for design, security and debugging, a mid-tier model for routine changes, a small one for renames, docs and lookups. The start card says which."
      />
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="balanceProviders"
        title="Balance across providers"
        description="That model may come from another signed-in provider whose plan has clearly more room before its window resets, so one plan does not run out while others sit unused. A thread stays on its provider once started."
      />
      <ToggleRow
        draft={draft}
        onChange={onChange}
        busy={false}
        setting="neverPaidOverage"
        title="Never move threads onto a paid login"
        description="Balancing never moves a thread onto a provider whose login pays per token through an API key, so it spends only plan room. A thread already on such a login stays there."
      />
      <ProjectProvider draft={draft} onChange={onChange} />
    </div>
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
          'Threads agents start in this project run only on this provider, whatever the others have left. Any provider lets Ramu pick by size and room.',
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
