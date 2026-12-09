import { z } from 'zod'
import { NOT_URGENT_CLASSES, type QuietThread } from '@ramu/shared/goneQuiet'
import type { LaterRequest } from '@ramu/shared/needsYouLater'
import { needsYouInput } from '@ramu/shared/hostOverview'
import { DEFAULT_QUIET_UNTIL_NEEDED } from '@ramu/shared/chat/noticeRouting'
import { GoneQuiet } from '../../background/goneQuiet'
import { MAIL_SERVERS, unansweredMail } from '../../connectors/suites/watch'
import { threadOps } from '../threadOps'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** How often the host asks whether Quiet until needed's interval has passed; the interval itself is hours. */
const QUIET_EVERY = 5 * 60_000

const target = z.object({
  class: z.enum(NOT_URGENT_CLASSES),
  scope: z
    .object({
      repo: z.string().min(1).max(300).optional(),
      projectId: id.optional(),
      to: z.string().min(1).max(320).optional(),
    })
    .strict(),
  since: z.number().int().nonnegative(),
  label: z.string().max(200).optional(),
})

const later = z.object({
  key: z.string().min(1).max(500),
  title: z.string().max(300),
  until: z.number().int().nonnegative().nullable(),
  fingerprint: z.string().max(200),
  target: target.optional(),
})

/** Gone quiet, Later and learned rules in Needs you: the host's own state and a few mail headers, no model call. */
export const registerGoneQuietHandlers: RegisterHandlers = (ctx) => {
  const { host, workspace, agents, memory, connectors, pullRequestIndex, loadPreferences, notifyAlert } = ctx
  const { threadSummaries } = threadOps(ctx)
  const parts = () => connectors?.suiteParts(MAIL_SERVERS, null) ?? Promise.resolve([])
  const quiet = new GoneQuiet({
    preferences: () => ({ ...DEFAULT_QUIET_UNTIL_NEEDED, ...loadPreferences().notifications.quietUntilNeeded }),
    threads: async () => {
      const tasks = await threadSummaries((all) => all)
      const { chats } = needsYouInput([{ id: 'host', data: { projects: [], tasks, agents: agents.all(), errors: [] } }])
      return chats.map((chat): QuietThread => {
        const task = tasks.find((entry) => entry.id === chat.taskId)!
        return { ...chat, title: task.title, projectId: task.projectId, archived: task.status === 'archived' }
      })
    },
    pullRequestUpdated: (url) => pullRequestIndex?.known().find((entry) => entry.pr.url === url)?.pr.updatedAt,
    mailboxes: async () => (await parts()).length > 0,
    unansweredMail: async (afterDays, now) => unansweredMail(await parts(), afterDays, now),
    getState: (key, fallback) => workspace.getAppState(key, fallback),
    setState: (key, value) => workspace.setAppState(key, value),
    remember: (rule, text) => {
      if (!memory?.enabled()) return null
      const day = new Date(rule.updatedAt).toISOString().slice(0, 10)
      const input = {
        projectId: rule.scope.projectId ?? null,
        kind: 'feedback' as const,
        title: `In Needs you: ${text}`.slice(0, 160),
        content: `The person kept putting this in Later in Needs you, so on ${day} Ramu learned: ${text}. Ramu hides what matches until it has waited that long; Undo in Needs you → Learned ends it.`,
        tags: ['needs-you-later'],
        importance: 2,
        expiresAt: null,
      }
      const still = rule.memoryId && memory.get(rule.memoryId).status === 'active' ? rule.memoryId : undefined
      return memory.save(input, { actor: 'user' }, still).memory.id
    },
    forget: (memoryId) => {
      try {
        memory?.archive(memoryId, { actor: 'user' }, 'Undone in Needs you')
      } catch {
        // Already gone.
      }
    },
    remembered: (memoryId) => {
      if (!memory) return true
      try {
        return memory.get(memoryId).status === 'active'
      } catch {
        return false
      }
    },
    notify: (items) =>
      notifyAlert?.({
        id: `quiet:${items.map((item) => `${item.id}@${item.since}`).join(',')}`.slice(0, 500),
        kind: 'quiet',
        body:
          items.length === 1
            ? 'Something has gone quiet and may need you.'
            : `${items.length} things have gone quiet and may need you.`,
      }),
    changed: () => host.send('workspace:changed', {}),
  })
  const tick = () =>
    void quiet.tick().catch((error: unknown) => console.error('Looking for what has gone quiet:', error))
  setTimeout(tick, 60_000).unref()
  setInterval(tick, QUIET_EVERY).unref()
  return {
    'threads.quiet': { args: z.tuple([]), run: () => quiet.snapshot() },
    'threads.later': { args: z.tuple([later]), run: (input: LaterRequest) => quiet.putLater(input) },
    'threads.bringBack': { args: z.tuple([id]), run: (entryId: string) => quiet.bringBack(entryId) },
    'threads.forgetRule': { args: z.tuple([id]), run: (ruleId: string) => quiet.undo(ruleId) },
  }
}
