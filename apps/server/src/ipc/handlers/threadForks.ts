import { z } from 'zod'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** **Fork from here** on a reply, and **Merge back** from the fork into the thread it came from. */
export const registerThreadForkHandlers: RegisterHandlers = (ctx) => {
  const forks = () => {
    if (!ctx.threadForks) throw new Error('Update this host to fork threads.')
    return ctx.threadForks
  }
  return {
    'threads.fork': {
      args: z.tuple([id, z.number().int().positive().max(10_000_000)]),
      run: (sessionId: string, replySeq: number) => forks().fork(sessionId, replySeq),
    },
    'threads.mergeBack': {
      args: z.tuple([id, z.object({ deliver: z.boolean().optional(), done: z.boolean().optional() }).strict()]),
      run: (forkTaskId: string, options: { deliver?: boolean; done?: boolean }) =>
        forks().mergeBack(forkTaskId, options),
    },
  }
}
