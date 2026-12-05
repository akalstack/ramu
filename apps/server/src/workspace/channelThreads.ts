import type { Db } from '../db'

/**
 * The channel whose **Can ask** sender started a thread, so Work → Threads lists it under that channel. Kept on the
 * host with the thread and removed with it.
 */
export const channelThreadKey = (taskId: string) => `channel-thread:${taskId}`

export function markChannelThread(db: Db, taskId: string, channel: { id: string; name: string }): void {
  db.prepare(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(channelThreadKey(taskId), JSON.stringify(channel))
}
