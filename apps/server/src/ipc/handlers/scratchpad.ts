import { z } from 'zod'
import { SCRATCHPAD_REPO, usesScratchpad } from '@ramu/shared/workspace/scratchpad'
import { lockCheckout } from '../helpers'
import { id, relPath } from '../schemas'
import type { HandlerContext, RegisterHandlers } from '../types'

/** A thread's scratchpad path, or the reason it has none. */
const scratchpadOf = (ctx: HandlerContext, taskId: string): string => {
  const binding = ctx.workspace.scratchpadBinding(taskId)
  if (!binding) throw new Error('Only a thread has a scratchpad.')
  return binding.cwd
}

/** Refuses while one of the thread's commands still runs from `path` (the scratchpad or a file in it). */
const refuseWhileRunning = (ctx: HandlerContext, taskId: string, path: string) => {
  const running = ctx.terminals
    .listBackground(taskId)
    .find((command) => (command.state === 'running' || command.state === 'stopping') && usesScratchpad(command, path))
  if (running) throw new Error(`“${running.command}” still runs from the scratchpad. Stop it first.`)
}

/** The scratchpad a thread's agent keeps its scripts, logs and drafts in: listed, cleared and promoted by the person. */
export const registerScratchpadHandlers: RegisterHandlers = (ctx) => {
  const { workspace } = ctx
  return {
    'scratchpad.list': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        scratchpadOf(ctx, taskId)
        return workspace.scratchpads.list(taskId)
      },
    },
    'scratchpad.delete': {
      args: z.tuple([id, relPath.min(1)]),
      run: (taskId: string, path: string) => {
        const root = scratchpadOf(ctx, taskId)
        refuseWhileRunning(ctx, taskId, `${root}/${path}`)
        return lockCheckout(ctx, root, () => workspace.scratchpads.deleteEntry(taskId, path))
      },
    },
    'scratchpad.clear': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        const root = scratchpadOf(ctx, taskId)
        refuseWhileRunning(ctx, taskId, root)
        return lockCheckout(ctx, root, () => workspace.scratchpads.clear(taskId))
      },
    },
    'scratchpad.moveToProject': {
      args: z.tuple([id, relPath.min(1), id, relPath.min(1)]),
      run: (taskId: string, path: string, repoId: string, target: string) => {
        const root = scratchpadOf(ctx, taskId)
        if (repoId === SCRATCHPAD_REPO) throw new Error('Choose a folder of the thread, not the scratchpad.')
        refuseWhileRunning(ctx, taskId, `${root}/${path}`)
        const destination = ctx.cwdOf(taskId, repoId)
        return lockCheckout(ctx, destination, () => workspace.scratchpads.moveTo(taskId, path, destination, target))
      },
    },
  }
}
