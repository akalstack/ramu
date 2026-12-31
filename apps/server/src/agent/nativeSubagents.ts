import { clipTextEnd } from '@ramu/shared/text'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentEvent, AgentSettings, AgentTask, AppPreferences, ProviderCatalog } from '@ramu/shared/types'
import { settingsKey, accountKey, nextStep } from '@ramu/shared/providers/routing'
import { errorMessage } from './util'
import type { SessionRecorder } from './sessionRecorder'
import type { FallbackRouter, FallbackRouterHost } from './fallbackRouter'
import type { SessionStore } from './sessionStore'
import type { AgentTasks } from './agentTasks'
import type { AgentService } from '../agent'

/** What NativeSubagents needs from the rest of the service. */
export interface NativeSubagentsHost
  extends
    Pick<SessionRecorder, 'record'>,
    Pick<FallbackRouter, 'policyOf' | 'routing' | 'withStep' | 'otherAccount' | 'freshAccountUsage' | 'loginsOf'>,
    Pick<FallbackRouterHost, 'apiKeyLogins' | 'signedOutLogins'>,
    Pick<SessionStore, 'helperRows' | 'get'>,
    Pick<AgentTasks, 'updateTask'> {
  catalog(refresh?: boolean): Promise<ProviderCatalog[]>
  continueNativeTask(): AgentService['continueNativeTask']
  preferences(): AppPreferences | undefined
}

/** The providers' own sub-agents (Claude's Agent tool, Codex's sub-agents and the like) that Ramu follows in a thread. */
export class NativeSubagents {
  constructor(private readonly host: NativeSubagentsHost) {}

  /** Native sub-agents already picked up again after a limit, so one is not continued twice. */
  private readonly continued = new Set<string>()

  /** A native sub-agent died on a usage limit: its task continues as a thread on the next fallback, with what it had done. */
  continueNative(id: string, task: AgentTask): void {
    const prefs = this.host.preferences()
    const start = this.host.continueNativeTask()
    if (!prefs || !start || task.taskType === 'local_bash') return
    const parent = this.host.get(id)
    if (!parent.settings.autoFallback || parent.parentId || this.continued.has(task.agentId)) return
    this.continued.add(task.agentId)
    void (async () => {
      const catalogs = await this.host.catalog()
      await this.host.freshAccountUsage(parent.provider)
      const routing = this.host.routing(parent.settings)
      const policy = this.host.policyOf(catalogs, prefs)
      const settings = { ...parent.settings, model: task.model ?? parent.settings.model }
      const account = routing
        ? this.host.otherAccount(
            settings,
            routing,
            catalogs,
            policy.switchAt,
            new Set([accountKey(parent.provider, settings.accountId)]),
          )
        : null
      const step = account
        ? {
            id: '',
            provider: parent.provider,
            model: settings.model,
            effort: settings.effort,
            serviceTier: settings.serviceTier,
            accountId: account,
          }
        : nextStep(policy.order, {
            usage: routing?.usage ?? [],
            accounts: routing?.accounts,
            catalogs,
            switchAt: policy.switchAt,
            attempted: new Set([settingsKey(parent.settings, catalogs)]),
            apiKeyLogins: this.host.apiKeyLogins(),
            signedOut: this.host.signedOutLogins(),
            from: settings,
            logins: this.host.loginsOf(id),
          })
      if (!step) return
      const lines = (this.host.helperRows(id).get(task.agentId) ?? [])
        .map((row) => JSON.parse(row.event) as AgentEvent)
        .filter((e) => e.kind !== 'agent')
        .map((e) =>
          e.kind === 'text'
            ? `AGENT: ${e.text}`
            : e.kind === 'tool-use'
              ? `TOOL ${e.name}: ${e.summary}`
              : e.kind === 'tool-result'
                ? `RESULT: ${e.summary}`
                : '',
        )
        .filter(Boolean)
        .join('\n')
      const prompt = `${task.prompt ?? task.name}\n\n<previous-attempt>\nA ${providerName(parent.provider)} sub-agent started this task and stopped when its usage limit was reached. What it had done so far:\n${clipTextEnd(lines, 30_000) || '(nothing recorded)'}\n</previous-attempt>\nContinue from where it stopped. Do not repeat finished work.`
      this.host.updateTask(id, task.agentId, {
        status: 'stopped',
        summary: `Stopped: ${providerName(parent.provider)} limit reached. Continuing on ${providerName(step.provider)} in a new thread.`,
      })
      const next: AgentSettings = { ...this.host.withStep(parent.settings, step), autoFallback: true }
      await start(id, { title: task.name, prompt }, next)
    })().catch((error) =>
      this.host.record(id, {
        kind: 'error',
        message: `Could not continue ${task.name} on the fallback: ${errorMessage(error)}`,
      }),
    )
  }
}
