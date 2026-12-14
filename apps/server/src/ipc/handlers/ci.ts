import { z } from 'zod'
import { CREATED_REPOSITORIES, ciPreview, queueCiProtection } from '../../workspace/ci/setup'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** Set up CI for a repository of a project: what it checks, and branch protection for the thread's pull request. */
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
