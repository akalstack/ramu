import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { AgentProvider, AgentSessionInfo } from '@ramu/shared/types'
import { acpAside } from '../providers/acp'
import { providerEnvironment } from '../providers/providerBinaries'
import { codexAside } from '../providers/codex'
import { claudeReplyText } from './claudeReply'
import { claudeTokens, claudeTurnModel } from './claudeStreamPump'
import type { OwnWorkUse } from './costReport'
import { InputQueue } from './inputQueue'
import type { QueryFn } from './types'
import { timeout } from './util'

/** What a side question needs from the service. */
export interface AsideHost {
  shutdown(): boolean
  /** Cancel callbacks of running background inferences, called when the service stops. */
  analysisStops: Set<() => void>
  providerQuery: QueryFn
  /** Counts the fork's call as Ramu's own work; a provider that reports no tokens still counts the call. */
  recordOwnWork(use: Omit<OwnWorkUse, 'purpose'>): void
}

/**
 * Answers a side question on a throwaway fork of the chat's own provider session, so it has the whole conversation
 * (files read, tool results, reasoning) and changes nothing. Null when there is nothing to fork or the fork failed.
 */
export async function answerOnFork(
  host: AsideHost,
  s: AgentSessionInfo,
  prompt: string,
): Promise<{ text: string; provider: AgentProvider; model: string } | null> {
  if (!s.providerSessionId || host.shutdown()) return null
  if (s.provider === 'codex' && process.env.RAMU_FAKE_AGENT !== '1') {
    const controller = new AbortController()
    const stop = () => controller.abort()
    host.analysisStops.add(stop)
    try {
      const answer = {
        text: await codexAside({
          accountId: s.settings.accountId ?? 'default',
          threadId: s.providerSessionId,
          cwd: s.cwd,
          model: s.settings.model,
          effort: s.settings.effort,
          prompt,
          signal: controller.signal,
        }),
        provider: 'codex' as const,
        model: s.settings.model,
      }
      count(host, { provider: 'codex', model: s.settings.model, accountId: s.settings.accountId ?? 'default' })
      return answer
    } catch {
      return null
    } finally {
      host.analysisStops.delete(stop)
    }
  }
  if (s.provider === 'opencode' && process.env.RAMU_FAKE_AGENT !== '1') {
    const controller = new AbortController()
    const stop = () => controller.abort()
    host.analysisStops.add(stop)
    try {
      const text = await acpAside({
        provider: 'opencode',
        accountId: s.settings.accountId ?? 'default',
        cwd: s.cwd,
        sessionId: s.providerSessionId,
        prompt,
        signal: controller.signal,
      })
      count(host, { provider: 'opencode', model: s.settings.model, accountId: s.settings.accountId ?? 'default' })
      return text ? { text, provider: 'opencode', model: s.settings.model } : null
    } catch {
      return null
    } finally {
      host.analysisStops.delete(stop)
    }
  }
  if (s.provider !== 'claude-code') return null
  const input = new InputQueue()
  const abort = new AbortController()
  const query = host.providerQuery({
    prompt: input,
    options: {
      cwd: s.cwd,
      resume: s.providerSessionId,
      forkSession: true,
      // The fork is thrown away after one answer; saved, it would copy the whole conversation into a new transcript.
      persistSession: false,
      tools: [],
      maxTurns: 1,
      abortController: abort,
      permissionMode: 'default',
      canUseTool: async () => ({ behavior: 'deny', message: 'A side question cannot use tools' }),
      // The thread's own login: its session lives there, and the default login may be the one at its limit.
      env: providerEnvironment('claude-code', undefined, s.settings.accountId ?? 'default', s.cwd),
      ...(s.settings.model ? { model: s.settings.model } : {}),
      ...(s.settings.effort ? { effort: s.settings.effort as Options['effort'] } : {}),
    },
  })
  input.push(prompt)
  input.close()
  const cancel = () => {
    abort.abort()
    query.close?.()
  }
  host.analysisStops.add(cancel)
  try {
    const text = await timeout(
      claudeReplyText(query, (m) =>
        count(host, {
          provider: 'claude-code',
          model: claudeTurnModel(m.modelUsage, s.settings.model).model ?? '',
          accountId: s.settings.accountId ?? 'default',
          costUsd: m.total_cost_usd ?? null,
          ...claudeTokens(m.usage),
        }),
      ),
      120_000,
      'The side question timed out',
    )
    return text.trim() ? { text: text.trim(), provider: 'claude-code', model: s.settings.model } : null
  } catch {
    return null
  } finally {
    host.analysisStops.delete(cancel)
    abort.abort()
    query.close?.()
  }
}

/** Counts a fork's call; counting never fails the answer. */
function count(host: AsideHost, use: Omit<OwnWorkUse, 'purpose' | 'costUsd'> & { costUsd?: number | null }): void {
  try {
    host.recordOwnWork({ ...use, costUsd: use.costUsd ?? null })
  } catch {}
}
