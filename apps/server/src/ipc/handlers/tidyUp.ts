import { z } from 'zod'
import { isInAppChat, isUnwrittenChat } from '@ramu/shared/chat/conversations'
import { projectGroups } from '@ramu/shared/chat/projectGroups'
import { parseTidyUp, TIDY_UP_MAX, TIDY_UP_QUIET_MS, tidyUpPrompt, type TidySuggestion } from '@ramu/shared/chat/tidyUp'
import { accountKey } from '@ramu/shared/identities'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { nearestEffort } from '@ramu/shared/providers/routing'
import { lightWorkModel, resolveWorkModel, withWorkModel } from '@ramu/shared/providers/workModel'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type ModelPreferences } from '@ramu/shared/types'
import { workGroup } from '@ramu/shared/workGroups'
import type { RegisterHandlers } from '../types'

/**
 * Suggests groups for this host's projects, with the model that writes titles. It only suggests: the device shows a
 * preview and saves what the person keeps. The provider is sent names, never anything said in a project.
 */
export const registerTidyUpHandlers: RegisterHandlers = ({
  workspace,
  agents,
  identities,
  chatContext,
  storedPreferences,
}) => {
  /** The title model, or a light one of the default model's provider while none is chosen. */
  const settingsFor = async (): Promise<AgentSettings> => {
    const choice = storedPreferences().titleModel ?? null
    const models = workspace.getAppState<ModelPreferences | null>('model-preferences', null)
    const usual = withWorkModel(DEFAULT_AGENT_SETTINGS, resolveWorkModel(choice, { models }))
    const offered = (await agents.catalog())
      .filter((catalog) => catalog.provider === usual.provider)
      .flatMap((catalog) => catalog.models)
    const settings = choice === null ? withWorkModel(usual, lightWorkModel(usual, offered) ?? usual) : usual
    const model = offered.find((entry) => entry.id === settings.model)
    return ownLogin(model ? { ...settings, effort: nearestEffort('low', model) } : settings)
  }

  /** Projects act as the default identity, so their names go to a login that identity may use. */
  const ownLogin = (settings: AgentSettings): AgentSettings => {
    if (!identities || identities.settings().identities.length < 2) return settings
    const key = accountKey('provider', settings.provider, settings.accountId ?? 'default')
    if (identities.allowed(null, key)) return settings
    const own = identities.ownAccount(null, key)
    if (!own) throw new Error('No login of this identity can do this. Choose one under Settings › Models.')
    return { ...settings, accountId: own.slice(own.lastIndexOf(':') + 1) }
  }

  /** The names of a project's repositories, but not those of another identity than the one its names go out as. */
  const repositories = (taskId: string) => {
    const identity =
      identities && identities.settings().identities.length >= 2 ? identities.defaultIdentity()?.id : null
    return (chatContext?.view(taskId) ?? []).flatMap((entry) =>
      entry.kind === 'repository' && (!identity || identities!.forProject(entry.id)?.id === identity)
        ? [entry.name]
        : [],
    )
  }

  return {
    'projects.suggestGroups': {
      args: z.tuple([]),
      run: async (): Promise<TidySuggestion> => {
        const projects = workspace
          .listTasks()
          .filter((task) => isInAppChat(task) && !isArchivedThread(task) && !isUnwrittenChat(task))
          .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
          .slice(0, TIDY_UP_MAX)
        if (!projects.length) return { groups: [], archive: [] }
        const told = projects.map(({ id, title, group }) => ({
          id,
          title,
          repositories: repositories(id),
          group: group?.name ?? null,
        }))
        const names = projectGroups(projects).map(({ group }) => group.name)
        const reply = await agents.analyze(tidyUpPrompt(told, names), await settingsFor(), 20_000, {
          // Under the 45 seconds a phone waits, so it hears why.
          timeoutMs: 40_000,
          defer: false,
          purpose: 'other',
        })
        const suggestion = parseTidyUp(reply.message, told)
        if (!suggestion) throw new Error('The model gave no groups. Try again.')
        // Only what has been quiet for a while can be finished, whatever its name suggests.
        const quiet = new Set(
          projects
            .filter(
              (task) =>
                !task.pinnedAt &&
                workGroup(task, task.goalState) === 'idle' &&
                Date.now() - task.lastActiveAt > TIDY_UP_QUIET_MS,
            )
            .map((task) => task.id),
        )
        return { ...suggestion, archive: suggestion.archive.filter((id) => quiet.has(id)) }
      },
    },
  }
}
