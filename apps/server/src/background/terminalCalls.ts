// The `terminalThreads.*` calls `ramu thread`, `ramu -p`, `ramu mcp serve` and `ramu acp` make over the local socket,
// and how a call made by an agent's own process is told apart from the person's.
import type { ProcessRoot } from '@ramu/shared/resources'
import { processOwners } from '@ramu/shared/servers'
import { z } from 'zod'
import { readProcesses } from './resources'
import { terminalCaller, terminalContinueRequest, terminalThreadRequest, type ThreadService } from './threads'

type Caller = z.infer<typeof terminalCaller>

/**
 * The thread whose agent started the calling process, or null for the person's own. The process tree finds it even
 * when a tool server's environment was cleared; the owner its environment names finds one that left the tree.
 */
export async function agentThreadOf(
  caller: Caller,
  sources: {
    roots: () => ProcessRoot[]
    /** The thread a session belongs to, or null when no session has that id. */
    taskOf: (sessionId: string) => string | null
  },
  processes: typeof readProcesses = readProcesses,
): Promise<string | null> {
  const roots = sources.roots()
  const owned = processOwners(await processes().catch(() => []), roots).get(caller.pid)
  // A terminal is the person's own, whichever thread it is open in.
  if (owned) return owned.item.kind === 'terminal' ? null : owned.taskId
  if (!caller.owner) return null
  const named = roots.find((root) => root.item.id === caller.owner)
  if (named) return named.item.kind === 'terminal' ? null : named.taskId
  return sources.taskOf(caller.owner)
}

const threadId = z.string().min(1).max(100)

export function terminalCalls(deps: {
  threads: () => ThreadService
  agentThread: (caller: Caller) => Promise<string | null>
  replyPermission: (sessionId: string, requestId: string, allow: boolean) => Promise<unknown>
}) {
  const agentOf = async (caller: Caller | undefined) => (caller && (await deps.agentThread(caller))) || undefined
  return async (method: string, args: unknown[] = []): Promise<unknown> => {
    const threads = deps.threads()
    if (method === 'terminalThreads.start') {
      const request = terminalThreadRequest.parse(args[0])
      return threads.startForTerminal(request, await agentOf(request.caller))
    }
    if (method === 'terminalThreads.continue') {
      const request = terminalContinueRequest.parse(args[0])
      return threads.continueForTerminal(request, await agentOf(request.caller))
    }
    if (method === 'terminalThreads.status') return threads.statusForTerminal(threadId.nullish().parse(args[0]))
    // Answers when the thread settles, or within a minute so the call never meets the socket's own time limit.
    if (method === 'terminalThreads.wait') return threads.waitForTerminal(threadId.parse(args[0]), 60_000)
    if (method === 'terminalThreads.message') {
      const [id, text, caller] = z
        .union([
          z.tuple([threadId, z.string().min(1).max(100_000)]),
          z.tuple([threadId, z.string().min(1).max(100_000), terminalCaller]),
        ])
        .parse(args)
      return threads.messageForTerminal(id, text, await agentOf(caller))
    }
    if (method === 'terminalThreads.get') return threads.terminalThread(threadId.parse(args[0]))
    if (method === 'terminalThreads.session') return threads.terminalSession(threadId.parse(args[0]))
    if (method === 'terminalThreads.latest')
      return threads.latestForTerminal(
        z
          .object({
            project: z.string().min(1).max(200).optional(),
            directories: z.array(z.string().min(1).max(4096)).max(4).optional(),
          })
          .parse(args[0]),
      )
    if (method === 'terminalThreads.answer') {
      const answer = z
        .object({
          sessionId: threadId,
          requestId: z.string().min(1).max(300),
          allow: z.boolean(),
          caller: terminalCaller.optional(),
        })
        .parse(args[0])
      if (answer.allow && (await agentOf(answer.caller)))
        throw new Error('Only the person can approve what a thread asks; an agent can only refuse it.')
      await deps.replyPermission(answer.sessionId, answer.requestId, answer.allow)
      return { answered: true }
    }
    throw new Error(`Unknown method ${method}`)
  }
}
