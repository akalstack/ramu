import { z } from 'zod'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** A thread's recording under way: seen by anyone who sees the thread, and ended by anyone who can act in it. */
export const registerRecordingHandlers: RegisterHandlers = ({ workspace, recordings }) => ({
  'recordings.current': {
    args: z.tuple([id]),
    run: (taskId: string) => {
      workspace.getTask(taskId)
      return recordings?.current(taskId) ?? null
    },
  },
  'recordings.stop': {
    args: z.tuple([id, z.string().uuid()]),
    run: (taskId: string, recordingId: string) => {
      workspace.getTask(taskId)
      // One that already ended has nothing left to stop. Its video, or why it has none, reaches the thread by itself.
      void recordings?.stop(taskId, { recordingId }).catch(() => {})
    },
  },
})
