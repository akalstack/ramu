// Settings as the last 1.x release saved them, read once into their 2.0 shape: by the v1 profile converter on the host
// and when a v1 settings export or backup is imported. Nothing else in 2.0 reads a 1.x name.
import { withThreadNotices, type NoticeKind } from './chat/noticeRouting'

/** Top-level settings 2.0 removed: Ramu always does what they chose between, or the screen they shaped is gone. */
const REMOVED = [
  'autoProjectSelection',
  'recentChats',
  'recentChatMode',
  'threadRowBranches',
  'warnModelChange',
  'showUsageLimits',
  'autoWatchPullRequests',
  'followPushChecks',
  'notifyAgentDone',
  'keepAwakeWhen',
  // How helpers Ramu ran itself were routed; 2.0 has no such helpers.
  'subagents',
]

/** Settings inside a group that 2.0 removed with thread summaries and the advisor's in-thread consultations. */
const REMOVED_INSIDE: Record<string, string[]> = {
  intelligence: ['summaryInterval', 'summaryMemory', 'summarySkills'],
  // An advisor runs as a review thread that reports back, so there is no waiting for it to choose.
  advisor: ['wait'],
}

/** Settings 2.0 names for the words the person sees. */
const RENAMED: Record<string, string> = { agentThreads: 'threadsStartThreads' }

/** Settings export groups 2.0 names for the words the person sees. */
const RENAMED_GROUPS: Record<string, string> = { plugins: 'connectors' }

/** The groups a 1.x settings export names, by their 2.0 ids. */
export const transferGroupsFromV1 = (groups: string[]) => groups.map((group) => RENAMED_GROUPS[group] ?? group)

/** Phone and device layer fields whose setting 2.0 removed. */
const REMOVED_LAYER_FIELDS = ['recentChatMode', 'modelChangeWarning']

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * Saved 1.x preferences in their 2.0 shape: removed settings dropped, renamed ones moved, and the agent notices someone
 * had turned off muted. Values 2.0 already reads pass through, so converting twice changes nothing.
 */
export function preferencesFromV1(saved: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...saved }
  for (const [from, to] of Object.entries(RENAMED))
    if (from in next) {
      if (!(to in next)) next[to] = next[from]
      delete next[from]
    }
  // **Tell me when an agent finishes** covered a thread's own notices, so turning it off mutes the same ones in 2.0.
  if (next.notifyAgentDone === false) {
    const notifications = isObject(next.notifications) ? next.notifications : {}
    const muted = Array.isArray(notifications.muted) ? (notifications.muted as NoticeKind[]) : []
    next.notifications = { ...notifications, muted: [...new Set(withThreadNotices(muted, false))] }
  }
  for (const key of REMOVED) delete next[key]
  for (const [group, keys] of Object.entries(REMOVED_INSIDE)) {
    const value = next[group]
    if (!isObject(value)) continue
    next[group] = Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))
  }
  return next
}

/** A saved 1.x phone or device preference layer without the fields of removed settings; anything else is kept as is. */
export function preferenceLayerFromV1(layer: unknown): unknown {
  if (!isObject(layer) || !isObject(layer.fields)) return layer
  const fields = Object.fromEntries(Object.entries(layer.fields).filter(([id]) => !REMOVED_LAYER_FIELDS.includes(id)))
  return { ...layer, fields }
}
