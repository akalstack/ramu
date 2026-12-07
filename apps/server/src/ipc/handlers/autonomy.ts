import { z } from 'zod'
import type { AutonomyActivityEntry } from '@ramu/shared/autonomyActivity'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** The ids an Undo needs stay on the host. */
const shown = ({ data: _data, ...entry }: AutonomyActivityEntry): AutonomyActivityEntry => entry

/** What agents did by themselves under the autonomy policy, with Undo. */
export const registerAutonomyHandlers: RegisterHandlers = ({ autonomyActivity }) => {
  const activity = () => {
    if (!autonomyActivity) throw new Error('This host keeps no list of what agents did.')
    return autonomyActivity
  }
  return {
    'autonomy.activity': { args: z.tuple([]), run: () => (autonomyActivity?.list() ?? []).map(shown) },
    'autonomy.undo': { args: z.tuple([id]), run: async (entryId: string) => shown(await activity().undo(entryId)) },
  }
}
