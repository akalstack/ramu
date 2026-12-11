import { ciSetupPrompt } from '@ramu/shared/ciWorkflow'
import { z } from 'zod'
import { CREATED_REPOSITORIES, ciPreview, queueCiProtection } from '../../workspace/ci/setup'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** Set up CI for a repository of a project by handing the work to an agent thread that opens a pull request. */
export const registerCiHandlers: RegisterHandlers = (ctx) => {
  const repoOf = (projectId: string, repoId: string) => {
    const repository = ctx.workspace.getRepository(repoId)
    if (repository.projectId !== projectId) throw new Error('Choose a repository of this project.')
    return repository
  }
  return {
    'ci.preview': {
      args: z.tuple([id, id]),
      run: async (projectId: string, repoId: string) => {
        const preview = await ciPreview(repoOf(projectId, repoId).root)
        const created = ctx.workspace.getAppState<string[]>(CREATED_REPOSITORIES, []).includes(repoId)
        return { ...preview, requireByDefault: created && (preview.forge === 'github' || preview.forge === 'gitlab') }
      },
    },
    'ci.setup': {
      args: z.tuple([id, id, z.boolean()]),
      // Kept compatible for older clients: starts an agent thread in a worktree instead of writing a hardcoded template.
      run: (projectId: string, repoId: string, requireCi: boolean) =>
        ctx.lock.run(`ci:${repoId}`, async () => {
          const repository = repoOf(projectId, repoId)
          const preview = await ciPreview(repository.root)
          const repos = ctx.workspace.listRepositories(projectId)
          const title = repos.length > 1 ? `Set up CI for ${repository.name}` : 'Set up CI'
          const prompt = ciSetupPrompt({
            repoName: repository.name,
            forge: preview.forge,
            path: preview.path,
            defaultBranch: preview.defaultBranch,
            exists: preview.exists,
            requireCi,
            multiRepo: repos.length > 1,
          })
          const task = await ctx.workspace.createTask({ projectId, title, mode: 'worktree' })
          try {
            const bindings = await ctx.workspace.setupTask(task.id)
            const failed = bindings.find((binding) => binding.setupState === 'failed')
            if (failed) throw new Error(failed.setupError || 'Workspace setup failed')
            if (requireCi) queueCiProtection(ctx.workspace, task.id, repoId)
            const scope = ctx.workspace.agentScope(task.id)
            // Ramu writes the setup request when the person asks for checks, so it shows as Ramu's message.
            await ctx.agents.startReviewed(task.id, scope, prompt, undefined, [], {
              kind: 'ramu',
              title: 'Set up checks for {0}',
              values: { 0: title },
            })
            ctx.host.send('workspace:changed', {})
            return { url: null, path: preview.path, protection: null }
          } catch (error) {
            await ctx.workspace.deleteTask(task.id, true).catch(() => {})
            throw error
          }
        }),
    },
    'ci.requireOnPullRequest': {
      args: z.tuple([id, id, id]),
      run: (taskId: string, projectId: string, repoId: string) => {
        repoOf(projectId, repoId)
        const task = ctx.workspace.getTask(taskId)
        if (task.projectId !== projectId) throw new Error('Choose a thread of this project.')
        queueCiProtection(ctx.workspace, taskId, repoId)
      },
    },
  }
}
