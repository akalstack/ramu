import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import type { Ability, AbilityRoute, AbilitySource } from '@ramu/shared/providers/abilities'
import type { AbilityDeclaration } from '../providers/adapter'
import { codexAbility } from '../providers/codexAbility'
import { MAX_ATTACHMENT_BYTES } from '../attachments'
import { claudeExecutable, providerEnvironment } from '../providers/providerBinaries'
import { classifyLimit } from '../providers/limitClassifier'
import { InputQueue } from './inputQueue'
import type { AgentRunnerFactory } from './agentRunner'
import type { AgentProvider, AgentSettings, Attachment } from '@ramu/shared/types'
import { randomUUID } from 'node:crypto'
import type { QueryFn } from './types'

/** What a step sends the other provider: the caller's request, rendered as one prompt, and the images it passed. */
export interface AbilityRequest {
  ability: Ability
  prompt: string
  /** Host paths of images the provider sees with the prompt. */
  images: string[]
}

export interface AbilityOutput {
  text: string
  images: { bytes: Buffer; extension: string }[]
  sources: AbilitySource[]
  tokens?: { input: number; output: number }
  /** What the provider reported the step cost, in US dollars, where it reports one. */
  costUsd?: number
  /** The context window the provider reported running the model with, in tokens. */
  contextWindow?: number
}

/** Runs one ability step on one provider login; Ramu's routing, approval and recording stay with the caller. */
export type AbilityRun = (
  route: AbilityRoute,
  declaration: AbilityDeclaration,
  request: AbilityRequest,
  signal: AbortSignal,
  timeoutMs: number,
) => Promise<AbilityOutput>

const markdownLinks = (text: string): AbilitySource[] =>
  [...text.matchAll(/\[([^\]\n]{1,200})\]\((https?:\/\/[^)\s]{1,500})\)/g)].slice(0, 10).map((match) => ({
    title: match[1]!,
    url: match[2]!,
  }))

/**
 * A Claude query with no tools but the one the step needs (or none), no MCP servers, no settings files and no project:
 * it starts in an empty folder and every other tool is refused.
 */
async function claudeAbility(
  query: QueryFn,
  route: AbilityRoute,
  tool: string | null,
  request: AbilityRequest,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<AbilityOutput> {
  const cwd = mkdtempSync(join(tmpdir(), 'ramu-ability-'))
  const input = new InputQueue()
  const abort = new AbortController()
  const stop = () => abort.abort()
  signal.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, timeoutMs)
  try {
    const run = query({
      prompt: input,
      options: {
        cwd,
        tools: tool ? [tool] : [],
        mcpServers: {},
        strictMcpConfig: true,
        settingSources: [],
        maxTurns: tool ? 8 : 1,
        abortController: abort,
        permissionMode: 'default',
        settings: { advisorModel: '' },
        pathToClaudeCodeExecutable: claudeExecutable(),
        env: providerEnvironment('claude-code', undefined, route.accountId),
        canUseTool: async (name, toolInput) =>
          name === tool
            ? { behavior: 'allow', updatedInput: toolInput }
            : { behavior: 'deny', message: 'Not available here' },
        ...(route.model ? { model: route.model } : {}),
      },
    })
    // Images the step reads (a vision call) go in as image blocks beside the prompt.
    input.push(
      request.prompt,
      request.images.map((path, index) => ({
        id: `image-${index + 1}`,
        name: basename(path),
        size: statSync(path).size,
        mimeType: /\.jpe?g$/i.test(path) ? 'image/jpeg' : /\.webp$/i.test(path) ? 'image/webp' : 'image/png',
        path,
      })),
    )
    input.close()
    let text = ''
    let tokens: AbilityOutput['tokens']
    let costUsd: number | undefined
    let contextWindow: number | undefined
    for await (const message of run) {
      if (message.type === 'assistant')
        for (const block of message.message.content) if (block.type === 'text') text += block.text
      if (message.type === 'result') {
        if (message.is_error)
          throw new Error(
            classifyLimit(message, { provider: 'claude-code', channel: 'error' })?.confidence === 'high'
              ? 'usage_limit_reached'
              : 'Claude could not finish the request.',
          )
        const usage = message.usage as { input_tokens?: number; output_tokens?: number } | undefined
        if (typeof usage?.input_tokens === 'number' && typeof usage.output_tokens === 'number')
          tokens = { input: usage.input_tokens, output: usage.output_tokens }
        if (typeof message.total_cost_usd === 'number') costUsd = message.total_cost_usd
        // The model that read the most input is the one that read the request; helper calls may use another.
        const reader = Object.values(message.modelUsage ?? {}).sort((a, b) => b.inputTokens - a.inputTokens)[0]
        if (reader && reader.contextWindow > 0) contextWindow = reader.contextWindow
      }
    }
    if (abort.signal.aborted)
      throw new Error(signal.aborted ? 'The ability call was stopped' : 'The ability call timed out')
    return {
      text: text.trim(),
      images: [],
      sources: markdownLinks(text),
      ...(tokens ? { tokens } : {}),
      ...(costUsd === undefined ? {} : { costUsd }),
      ...(contextWindow ? { contextWindow } : {}),
    }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    abort.abort()
    rmSync(cwd, { recursive: true, force: true })
  }
}

function imageFile(path: string): { bytes: Buffer; extension: string } {
  const size = statSync(path).size
  if (size <= 0 || size > MAX_ATTACHMENT_BYTES) throw new Error('The generated image is empty or larger than 10 MB.')
  const extension = /\.(png|jpe?g|webp|gif)$/i.exec(path)?.[1]?.toLowerCase() ?? 'png'
  return { bytes: readFileSync(path), extension }
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

/**
 * Any other provider through its own thread runner (Cursor, Antigravity): one turn in an empty folder, read-only, with
 * the prompt and any images. Its tools stay refused except, for web search, the provider's own search and fetch.
 */
async function runnerAbility(
  factory: AgentRunnerFactory,
  route: AbilityRoute,
  request: AbilityRequest,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<AbilityOutput> {
  const cwd = mkdtempSync(join(tmpdir(), 'ramu-ability-'))
  const settings: AgentSettings = {
    provider: route.provider,
    model: route.model,
    ...(route.accountId && route.accountId !== 'default' ? { accountId: route.accountId } : {}),
    effort: null,
    access: 'edits',
    autoFallback: false,
  }
  const attachments: Attachment[] = request.images.map((path) => {
    const extension = /\.([a-z]+)$/i.exec(path)?.[1]?.toLowerCase() ?? 'png'
    return {
      id: randomUUID(),
      name: basename(path),
      size: statSync(path).size,
      mimeType: IMAGE_TYPES[extension] ?? 'image/png',
      path,
    }
  })
  const makesImages = request.ability === 'image_generation' || request.ability === 'image_edit'
  const started = Date.now()
  // Where the provider says it saved a picture: its own tool results and its reply name the file.
  const mentioned: string[] = []
  let runner: ReturnType<AgentRunnerFactory> | undefined
  let text = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => void runner?.stop()
  signal.addEventListener('abort', stop, { once: true })
  try {
    text = await new Promise<string>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('The ability step timed out')), timeoutMs)
      signal.addEventListener('abort', () => reject(new Error('The ability step was stopped')), { once: true })
      runner = factory(
        { cwd, additionalDirs: [], covers: [] },
        settings,
        (event, limit) => {
          if (event.kind === 'text') text = event.text
          else if (makesImages && event.kind === 'tool-result') mentioned.push(JSON.stringify(event))
          else if (event.kind === 'result')
            event.isError
              ? reject(Object.assign(new Error(event.text), limit === true ? { code: 'usage_limit_reached' } : {}))
              : resolve(text)
          else if (event.kind === 'error')
            reject(Object.assign(new Error(event.message), limit === true ? { code: 'usage_limit_reached' } : {}))
          else if (event.kind === 'state' && event.state === 'failed') reject(new Error('The provider failed'))
          else if (event.kind === 'permission-request')
            runner?.replyPermission(
              event.requestId,
              request.ability === 'web_search'
                ? /search|fetch|web/i.test(event.toolName)
                : makesImages && /image|subagent/i.test(event.toolName),
            )
        },
        true,
      )
      const prompt = makesImages
        ? `${request.prompt}\n\nThen give the absolute path of each image file you saved.`
        : request.prompt
      void runner.start(prompt, null, attachments).catch(reject)
    })
  } finally {
    if (timer) clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    await runner?.stop().catch(() => {})
    rmSync(cwd, { recursive: true, force: true })
  }
  return {
    text: text.trim(),
    images: makesImages ? freshImages([text, ...mentioned].join('\n'), started) : [],
    sources: markdownLinks(text),
  }
}

/**
 * Pictures a provider saved during this step, found by the absolute paths it named. Only image files written since the
 * step began are read, so a path it repeats from elsewhere never sends an older file.
 */
export function freshImages(said: string, since: number): { bytes: Buffer; extension: string }[] {
  // Folders such as Application Support hold spaces, so a match may begin inside the sentence before the path; each
  // later " /" in it is tried as the start too.
  const paths = new Set<string>()
  for (const match of said.matchAll(/(?:\/|[A-Za-z]:\\)[^\n"'()<>[\]`|*?]*?\.(?:png|jpe?g|webp|gif)(?![\w.])/gi)) {
    const found = match[0]
    paths.add(found)
    for (let at = found.indexOf(' /'); at >= 0; at = found.indexOf(' /', at + 1)) paths.add(found.slice(at + 1))
  }
  const images: { bytes: Buffer; extension: string }[] = []
  const read = new Set<string>()
  for (const path of paths) {
    if (images.length === 4 || !isAbsolute(path)) continue
    try {
      const file = realpathSync(path.includes('%') ? decodeURI(path) : path)
      if (read.has(file) || statSync(file).mtimeMs < since - 1000) continue
      read.add(file)
      images.push(imageFile(file))
    } catch {
      continue
    }
  }
  return images
}

/**
 * The real step: Codex through its app-server, Claude through the Agent SDK, and other providers that declare
 * abilities (Cursor, Antigravity) through their own thread runner.
 */
export function abilityRunner(
  query: QueryFn,
  runners?: (provider: AgentProvider) => AgentRunnerFactory | undefined,
): AbilityRun {
  return async (route, declaration, request, signal, timeoutMs) => {
    const tool = 'tool' in declaration.via ? declaration.via.tool : null
    if (route.provider === 'claude-code') return claudeAbility(query, route, tool, request, signal, timeoutMs)
    if (route.provider !== 'codex') {
      const factory = runners?.(route.provider)
      if (!factory) throw new Error('This provider has no ability Ramu can call.')
      return runnerAbility(factory, route, request, signal, timeoutMs)
    }
    const cwd = mkdtempSync(join(tmpdir(), 'ramu-ability-'))
    try {
      const out = await codexAbility({
        accountId: route.accountId,
        model: route.model,
        tool: tool === 'image_gen' || tool === 'web_search' ? tool : null,
        longContext: 'contextWindow' in declaration.via,
        prompt: request.prompt,
        images: request.images,
        cwd,
        signal,
        timeoutMs,
      })
      return {
        text: out.text.trim(),
        images: out.images
          .slice(0, 4)
          .map((image) =>
            'path' in image ? imageFile(image.path) : { bytes: Buffer.from(image.base64, 'base64'), extension: 'png' },
          ),
        sources: out.sources.length ? out.sources : markdownLinks(out.text),
        ...(out.tokens ? { tokens: out.tokens } : {}),
        ...(out.contextWindow ? { contextWindow: out.contextWindow } : {}),
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
