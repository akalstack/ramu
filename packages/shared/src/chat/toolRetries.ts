import type { AgentEvent } from '../types'
import { ramuTool } from '@ramu/shared/chat/ramuTools'

/**
 * Failed Ramu calls the agent straight away repeated, the repeat working. A tool listed by name only fails until its
 * schema is loaded, and a call missing an argument fails once: the retry is the row that matters, so the failed ones
 * before it drop out and the transcript shows what happened rather than the false starts.
 */
export function retriedFailures(events: readonly AgentEvent[]): Set<string> {
  const failed = new Set<string>()
  for (const event of events) {
    if (event.agentId) continue
    if (event.kind === 'tool-use' && event.status === 'failed') failed.add(event.toolUseId)
    else if (event.kind === 'tool-result' && (event.isError || event.status === 'failed')) failed.add(event.toolUseId)
  }
  const retried = new Set<string>()
  let streak: { name: string; ids: string[] } = { name: '', ids: [] }
  for (const event of events) {
    if (event.agentId || event.kind !== 'tool-use') continue
    const name = ramuTool(event)?.name
    if (!name) {
      streak = { name: '', ids: [] }
      continue
    }
    if (failed.has(event.toolUseId)) {
      streak = streak.name === name ? { name, ids: [...streak.ids, event.toolUseId] } : { name, ids: [event.toolUseId] }
      continue
    }
    if (streak.name === name) for (const id of streak.ids) retried.add(id)
    streak = { name: '', ids: [] }
  }
  return retried
}
