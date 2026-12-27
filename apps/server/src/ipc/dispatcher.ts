import { checkRpcResult } from '@ramu/shared/rpcResults'
import { RPC_RESULTS } from '@ramu/shared/rpcResults.generated'
import { operationLabels } from '../background/activity'
import { describeValidationError } from '../validation'
import { createHandlerContext } from './context'
import { registerHandlers } from './registry'
import type { RuntimeHost, Services } from './types'

/**
 * Methods that change which projects, chats or sessions exist, or how the sidebar shows them. A push counts: what
 * cleanup holds for commits not pushed is read again from it.
 */
const WORKSPACE_MUTATIONS =
  /^(git\.push|projects\.(create|addFolder|rename|setRouting|setIcon|remove|reorder|setActions|setActionVisibility|resetActionOrder|reorderActions)|folders\.(addProject|connectCheckout|clone)|repos\.(add|remove)|workspaces\.(rename|remove)|tasks\.(create|rename|pin|reorder|done|archive|delete|setup|generateTitle)|thread\.start|agent\.(start|delete|submit|send|sendQueuedNow|sendAllQueuedNow|steerAllQueued|resumeQueue|goal\.control))$/

/**
 * Methods that change only a thread's own row: clients re-read the thread list, not every project and repository. A
 * message sent or queued in a thread changes its done mark and activity, nothing about projects.
 */
const THREAD_ROW_MUTATIONS =
  /^(tasks\.(rename|pin|reorder|done|archive)|git\.push|agent\.(submit|send|sendQueuedNow|sendAllQueuedNow|steerAllQueued|resumeQueue|goal\.control))$/

export function createDispatcher(host: RuntimeHost, services: Services) {
  const { workspace } = services
  // Bursts (create + setup + start) collapse into one trailing notification.
  let workspaceTimer: ReturnType<typeof setTimeout> | undefined
  let threadsOnly = true
  const announceWorkspaceChange = (method: string) => {
    clearTimeout(workspaceTimer)
    threadsOnly &&= THREAD_ROW_MUTATIONS.test(method)
    workspaceTimer = setTimeout(() => {
      host.send('workspace:changed', threadsOnly ? { scope: 'threads' } : {})
      threadsOnly = true
    }, 40)
  }
  const ctx = createHandlerContext(host, services)
  const methods = registerHandlers(ctx)

  return {
    invoke(method: unknown, args: unknown): unknown {
      if (typeof method !== 'string' || !Object.hasOwn(methods, method))
        throw new Error(`Unknown method ${String(method)}`)
      const m = methods[method]!
      const parsed = m.args.safeParse(args)
      // People see this message, so it must read as a sentence rather than as a list of schema issues.
      if (!parsed.success) throw new Error(describeValidationError(parsed.error))
      const run = () => {
        try {
          const value = checked(method, m.run(...parsed.data))
          if (!(value instanceof Promise)) {
            services.telemetry?.record(method, parsed.data)
            return value
          }
          return value.then(
            (result) => {
              services.telemetry?.record(method, parsed.data)
              return result
            },
            (error) => {
              services.diagnostics?.record('service-error', error)
              throw error
            },
          )
        } catch (error) {
          services.diagnostics?.record('service-error', error)
          throw error
        }
      }
      const label = operationLabels[method]
      let detail: string | undefined
      if (label && method.startsWith('git.') && typeof parsed.data[1] === 'string') {
        try {
          detail = workspace.getRepository(parsed.data[1]).name
        } catch {}
      }
      const result = label ? ctx.activity.run(label, detail, run) : run()
      if (!WORKSPACE_MUTATIONS.test(method)) return result
      // Every connected client (desktop windows, paired phones) reloads its project and chat lists from this.
      if (result instanceof Promise)
        return result.then((value) => {
          announceWorkspaceChange(method)
          return value
        })
      announceWorkspaceChange(method)
      return result
    },
    /** A thread's folder moved: its watchers close, and the next read of its folders watches the new place. */
    releaseWatchers(taskId: string) {
      ctx.watchers.release(taskId)
    },
    close() {
      ctx.workspace.settingsStore?.close()
      ctx.providers.close()
      ctx.updates.close()
      ctx.awake.close()
      ctx.watchers.close()
    },
  }
}

/**
 * Under tests, every answer is checked against the result its method declares, after the trip through JSON a client
 * sees, so a handler and its declared type cannot drift apart unnoticed. Clients check the same in production.
 */
function checked(method: string, value: unknown): unknown {
  if (!process.env.VITEST || process.env.RAMU_RESULT_CHECKS === '0') return value
  const check = (result: unknown) => {
    checkRpcResult(RPC_RESULTS, method, result === undefined ? undefined : JSON.parse(JSON.stringify(result)))
    return result
  }
  return value instanceof Promise ? value.then(check) : check(value)
}
