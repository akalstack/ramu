import { createHash } from 'node:crypto'
import {
  SYSTEM_PROMPT_DYNAMIC_BOUNDARY,
  type CanUseTool,
  type ClaimOptions,
  type HookCallback,
  type Options,
  type Query,
  type SpareProcess,
} from '@anthropic-ai/claude-agent-sdk'
import { HELPER_PROMPT } from './guidance'
import type { InputQueue } from './inputQueue'
import type { Spare } from './warmSpares'

type Hooks = NonNullable<Options['hooks']>

/** What a helper's launch gives the spare it claims: the callbacks Claude Code was started with stand in for these. */
interface Bound {
  canUseTool: CanUseTool
  hooks: Options['hooks']
}

/** A parked Claude Code process for the next helper, with the callbacks it calls bound once a helper claims it. */
export interface ClaudeSpare extends Spare {
  process: SpareProcess
  bind(target: Bound): void
}

/**
 * Per-session options Claude Code takes when a spare is claimed, or that Ramu sets after the claim (Ramu's server, whose
 * token is the helper's own). Everything else is fixed when the spare starts, so it is part of the spare's key.
 */
const CLAIMED = new Set([
  'cwd',
  'model',
  'permissionMode',
  'additionalDirectories',
  'resume',
  'abortController',
  'mcpServers',
  'canUseTool',
  'hooks',
  'spawnClaudeCodeProcess',
  'systemPrompt',
])

const fixedOptions = (options: Options): Partial<Options> =>
  Object.fromEntries(Object.entries(options).filter(([name]) => !CLAIMED.has(name)))

/** Which hook runs where: the callbacks change per helper, the shape must not. */
const hookShape = (hooks: Options['hooks']) =>
  JSON.stringify(
    Object.entries(hooks ?? {}).map(([event, matchers]) => [
      event,
      (matchers ?? []).map((matcher) => [matcher.matcher ?? null, matcher.hooks.length, matcher.timeout ?? null]),
    ]),
  )

/**
 * What a spare must have been started with to serve this launch: its folder, login and environment, settings, tools and
 * hook layout. Hashed, so no value (the environment holds the login's paths) is kept in memory as text.
 */
export function spareKey(options: Options): string {
  return createHash('sha256')
    .update(JSON.stringify([options.cwd ?? '', fixedOptions(options), hookShape(options.hooks)]))
    .digest('hex')
}

/**
 * The options a spare starts with: the launch's own, with Ramu's callbacks standing in until a helper claims it, only
 * the helper prompt's fixed opening (the rest is appended on claim) and no MCP server yet.
 */
export function spareOptions(
  options: Options,
  spawn: Options['spawnClaudeCodeProcess'],
): { options: Options; bind(target: Bound): void } {
  let target: Bound | null = null
  const canUseTool: CanUseTool = (...args) =>
    target
      ? target.canUseTool(...args)
      : Promise.resolve({ behavior: 'deny', message: 'This helper has not started yet.' })
  const hooks: Hooks | undefined = options.hooks
    ? Object.fromEntries(
        Object.entries(options.hooks).map(([event, matchers]) => [
          event,
          (matchers ?? []).map((matcher, at) => ({
            ...matcher,
            hooks: matcher.hooks.map((_, index): HookCallback => (input, toolUseId, opts) => {
              const hook = target?.hooks?.[event as keyof Hooks]?.[at]?.hooks[index]
              return hook ? hook(input, toolUseId, opts) : Promise.resolve({})
            }),
          })),
        ]),
      )
    : undefined
  return {
    options: {
      ...fixedOptions(options),
      systemPrompt: [HELPER_PROMPT, SYSTEM_PROMPT_DYNAMIC_BOUNDARY],
      canUseTool,
      ...(hooks ? { hooks } : {}),
      ...(spawn ? { spawnClaudeCodeProcess: spawn } : {}),
    },
    bind: (bound) => {
      target = bound
    },
  }
}

/** The text after the helper prompt's boundary, which a claimed spare appends. */
function appendedPrompt(systemPrompt: Options['systemPrompt']): string | undefined {
  if (!Array.isArray(systemPrompt)) return undefined
  const at = systemPrompt.indexOf(SYSTEM_PROMPT_DYNAMIC_BOUNDARY)
  const tail = at < 0 ? [] : systemPrompt.slice(at + 1)
  return tail.length ? tail.join('\n\n') : undefined
}

/**
 * Binds a spare to a helper's launch. The first message waits (in `input`) until Claude Code took the claim and Ramu's
 * server, so the helper never runs without its tools; `ready` rejects when the spare refused or died before that, and
 * the launch then starts cold.
 */
export function claimSpare(
  spare: ClaudeSpare,
  input: InputQueue,
  options: Options,
): { query: Query; ready: Promise<void> } {
  spare.bind({ canUseTool: options.canUseTool!, hooks: options.hooks })
  const appendSystemPrompt = appendedPrompt(options.systemPrompt)
  const claim: ClaimOptions = {
    cwd: options.cwd!,
    ...(options.model ? { model: options.model } : {}),
    ...(options.permissionMode ? { permissionMode: options.permissionMode } : {}),
    ...(options.additionalDirectories?.length ? { additionalDirectories: options.additionalDirectories } : {}),
    ...(appendSystemPrompt ? { appendSystemPrompt } : {}),
  }
  const query = spare.process.claim({ prompt: input, options: claim })
  // Any refusal, a refused model included, starts the launch cold: nothing was sent yet, and the helper must run on the
  // model it was asked on.
  const ready = spare.process.claimed.then(async () => {
    if (options.mcpServers) await query.setMcpServers(options.mcpServers)
  })
  return { query, ready }
}
