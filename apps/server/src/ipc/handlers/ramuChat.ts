import { z } from 'zod'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** Ramu's chat on this host, and the chore steps its threads can undo. */
export const registerRamuChatHandlers: RegisterHandlers = (ctx) => {
  const chat = () => {
    if (!ctx.ramuChat) throw new Error('Update this host to use Ramu’s chat.')
    return ctx.ramuChat
  }
  return {
    'ramuChat.get': {
      args: z.tuple([]),
      run: () => chat().ensure(),
    },
    'ramuChat.startFresh': {
      args: z.tuple([]),
      run: () => chat().startFresh(),
    },
    'chores.steps': {
      args: z.tuple([id]),
      run: (taskId: string) => {
        ctx.workspace.getTask(taskId)
        return ctx.workspace.trash.steps(taskId)
      },
    },
    'chores.undo': {
      args: z.tuple([z.string().uuid()]),
      run: (stepId: string) => ctx.workspace.trash.undo(stepId),
    },
  }
}
