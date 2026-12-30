import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { PROBLEM_CATEGORIES, problemBrief, redactDiagnostics } from '@ramu/shared/problems'
import type { ProblemLog } from './problems'

export const PROBLEMS_GUIDE = `The problem log holds every moment the person had to work around Ramu: a stuck thread, a wrong limit, an unexpected prompt, disk growth, a lost report, a crash or slowness. The person adds entries with Report a problem; crashes in the service, the desktop app and the phone are added by themselves, one entry per stack with a count. Each entry keeps the diagnostics of its moment: versions, the end of the service log and its recent errors, resources and the agent limit, queued commands, disk use, the attached thread's state, last turn and goal, and running threads. Secrets in them are redacted.

problems_list lists entries newest first (open ones by default; since narrows them to the last hours, such as 24 for today). problem_read returns one entry with its diagnostics and a markdown brief. Both only read. To fix one, find the cause in the Ramu repository from its diagnostics, fix it with a test, and tell the person the commit so they can mark it fixed in Settings › Diagnostics › Problems.`

/** problems_list and problem_read: the problem log, read-only, for a thread that fixes what the person ran into. */
export function registerProblemTools(server: McpServer, problems: ProblemLog): void {
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  server.registerTool(
    'problems_list',
    {
      description:
        'List the problems the person reported about Ramu and the crashes Ramu caught, newest first: id, time, category, note, status (open or fixed), how many times it happened and the thread it names. Read one with problem_read. Read-only.',
      inputSchema: {
        status: z.enum(['open', 'fixed', 'all']).default('open'),
        since: z
          .number()
          .int()
          .min(1)
          .max(24 * 90)
          .optional()
          .describe('Only entries that happened in the last this many hours, such as 24 for today.'),
        category: z.enum(PROBLEM_CATEGORIES).optional(),
        limit: z.number().int().min(1).max(200).default(50),
      },
    },
    ({ status, since, category, limit }) => {
      const after = since ? Date.now() - since * 3_600_000 : 0
      const all = problems
        .list()
        .filter(
          (entry) =>
            (status === 'all' || entry.status === status) &&
            entry.lastAt >= after &&
            (!category || entry.category === category),
        )
      return result({
        problems: all.slice(0, limit).map((entry) => ({
          id: entry.id,
          at: new Date(entry.at).toISOString(),
          ...(entry.count > 1 ? { count: entry.count, lastAt: new Date(entry.lastAt).toISOString() } : {}),
          category: entry.category,
          note: entry.note,
          status: entry.status,
          source: entry.source,
          ...(entry.threadId ? { threadId: entry.threadId, thread: entry.threadTitle } : {}),
          ...(entry.fixedIn ? { fixedIn: entry.fixedIn } : {}),
        })),
        ...(all.length > limit ? { more: all.length - limit } : {}),
      })
    },
  )
  server.registerTool(
    'problem_read',
    {
      description:
        "Read one problem from problems_list in full: the person's note and the diagnostics kept when it happened (versions, service log and errors, resources, disk, the thread's state, last turn and goal, running threads, a crash's stack), with a markdown brief to work from. Read-only.",
      inputSchema: { id: z.string().uuid() },
    },
    ({ id }) => {
      const kept = problems.read(id)
      // One kept by an earlier version may still name a provider login.
      const problem = { ...kept, diagnostics: redactDiagnostics(kept.diagnostics) }
      return result({ ...problem, brief: problemBrief(problem) })
    },
  )
}
