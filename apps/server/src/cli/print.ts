// `ramu -p "prompt"`: one turn on this host, its answer on stdout, following the conventions of `claude -p`.
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { localRunHost, projectDirectories, thisCaller } from './runHost'
import { fail, leaf } from './shared'
import { runTurn, type RunHost, type ThreadChoice, type TurnHandlers, type TurnRequest, type TurnResult } from './turn'

export const ACCESS_LEVELS = ['edits', 'auto', 'full'] as ['edits', 'auto', 'full']
export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
]

/** Grok Build keeps the id `cursor` it was saved under; its new name works on the command line too. */
const GROK_BUILD = 'grok-build'

/** The model flags `ramu -p`, `ramu mcp serve` and `ramu acp` share. */
export const CHOICE_ARGS = {
  provider: {
    type: 'enum',
    options: [...AGENT_PROVIDERS, GROK_BUILD] as string[],
    description: 'The agent to run it on',
  },
  model: { type: 'string', valueHint: 'name', description: 'A model, such as opus or gpt-5.5' },
  effort: { type: 'enum', options: EFFORTS as string[], description: 'How hard the model thinks' },
} as const

export function choiceFrom(args: { provider?: unknown; model?: unknown; effort?: unknown }): ThreadChoice {
  return {
    ...(args.provider
      ? { provider: (args.provider === GROK_BUILD ? 'cursor' : args.provider) as ThreadChoice['provider'] }
      : {}),
    ...(args.model ? { model: String(args.model) } : {}),
    ...(args.effort ? { effort: args.effort as ThreadChoice['effort'] } : {}),
  }
}

export type OutputFormat = 'text' | 'json' | 'stream-json'

export const EXIT = { success: 0, error: 1, 'needs-input': 3, cancelled: 130 } as const

/** Writes a turn in the chosen format. `json` and `stream-json` use the field names `claude -p` uses. */
export function printer(
  format: OutputFormat,
  partial: boolean,
  write: (line: string) => void,
  now: () => number = Date.now,
) {
  const started = now()
  let session = ''
  let pending: { id: string; text: string; agentId?: string } | null = null
  const line = (value: object) => write(JSON.stringify({ ...value, session_id: session }))
  const message = (role: 'assistant' | 'user', content: object, agentId?: string) =>
    line({ type: role, message: { role, content: [content] }, ...(agentId ? { parent_tool_use_id: agentId } : {}) })
  // A reply streams in steps; it is one `assistant` line, written when the next thing shows it is whole.
  const flush = () => {
    if (pending) message('assistant', { type: 'text', text: pending.text }, pending.agentId)
    pending = null
  }
  const handlers: TurnHandlers = {
    started: (info) => {
      session = info.threadId
      if (format === 'stream-json')
        line({ type: 'system', subtype: 'init', model: info.model ?? '', permissionMode: info.access ?? '' })
    },
    ...(format === 'stream-json'
      ? {
          event: (event: AgentEvent) => {
            if (event.kind === 'text') {
              const id = event.messageId ?? ''
              if (pending && pending.id !== id) flush()
              pending = { id, text: event.text, ...(event.agentId ? { agentId: event.agentId } : {}) }
              if (!id) flush()
            } else if (event.kind === 'tool-use') {
              flush()
              message(
                'assistant',
                { type: 'tool_use', id: event.toolUseId, name: event.name, input: event.input ?? event.summary },
                event.agentId,
              )
            } else if (event.kind === 'tool-result' && !event.running) {
              flush()
              message(
                'user',
                { type: 'tool_result', tool_use_id: event.toolUseId, content: event.summary, is_error: event.isError },
                event.agentId,
              )
            }
          },
          ...(partial
            ? {
                delta: (kind: 'text' | 'thinking', _id: string, text: string) =>
                  line({
                    type: 'stream_event',
                    event: {
                      type: 'content_block_delta',
                      delta:
                        kind === 'text' ? { type: 'text_delta', text } : { type: 'thinking_delta', thinking: text },
                    },
                  }),
              }
            : {}),
        }
      : {}),
  }
  const end = (result: TurnResult) => {
    session = result.threadId
    flush()
    const answer = result.status === 'error' ? result.error || result.text : result.text
    if (format === 'text') {
      if (answer && result.status !== 'error') write(answer)
      return
    }
    line({
      type: 'result',
      subtype:
        result.status === 'success'
          ? 'success'
          : result.status === 'error'
            ? 'error_during_execution'
            : result.status.replace('-', '_'),
      is_error: result.status !== 'success',
      result: answer,
      duration_ms: now() - started,
      total_cost_usd: result.costUsd,
      permission_denials: result.denied.map((denial) => ({ tool_name: denial.tool, title: denial.title })),
      ...(result.waitingOn.length ? { waiting_on: result.waitingOn } : {}),
    })
  }
  return { handlers, end }
}

export interface PrintOptions extends ThreadChoice {
  prompt: string
  format: OutputFormat
  partial?: boolean
  project?: string
  cwd: string
  checkout?: 'current' | 'worktree'
  resume?: string
  continue?: boolean
  title?: string
  as?: string
}

/** Runs one `-p` turn and gives the exit code. Notes for the person go to `say`, the answer alone to `write`. */
export async function print(
  host: RunHost,
  options: PrintOptions,
  io: { write: (line: string) => void; say: (line: string) => void },
  run: { signal?: AbortSignal; caller?: { pid: number; owner?: string } } = {},
): Promise<number> {
  const output = printer(options.format, options.partial ?? false, io.write)
  const { prompt, access, provider, model, effort } = options
  const choice: ThreadChoice = { access, provider, model, effort }
  const directories = projectDirectories(options.cwd)
  let threadId = options.resume
  let result: TurnResult
  try {
    if (!threadId && options.continue) {
      threadId =
        (await host.call<string | null>('terminalThreads.latest', [
          options.project ? { project: options.project } : { directories },
        ])) ?? undefined
      if (!threadId)
        throw new Error('No thread started from a terminal in this repository yet, so nothing to continue.')
    }
    const request: TurnRequest = threadId
      ? // A thread with Full access is continued only when the call says so.
        { kind: 'continue', threadId, prompt, limit: 'auto', ...choice }
      : {
          kind: 'start',
          prompt,
          ...choice,
          access: access ?? 'edits',
          ...(options.project ? { project: options.project } : { directories }),
          // Like `claude -p`, it works in the folder itself unless another thread already does.
          checkout: options.checkout ?? 'current',
          ...(options.title ? { title: options.title } : {}),
          ...(options.as ? { as: options.as } : {}),
        }
    result = await runTurn(
      host,
      request,
      {
        ...output.handlers,
        // Nobody is at the terminal to answer, so what needs approval is refused, as `claude -p` does.
        permission: async (asked) => {
          io.say(`ramu: refused: ${asked.title} (run with --access auto or full to let it)`)
          return 'deny'
        },
        note: (line) => io.say(`ramu: ${line}`),
      },
      run,
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    result = {
      status: 'error',
      threadId: threadId ?? '',
      text: '',
      error: message,
      waitingOn: [],
      denied: [],
      costUsd: null,
    }
  }
  output.end(result)
  if (result.status === 'error') io.say(`ramu: ${result.error}`)
  if (result.status === 'needs-input') {
    io.say(`ramu: the thread waits for you. Answer it in Ramu, then continue with ramu -p -r ${result.threadId} "…"`)
    for (const line of result.waitingOn) io.say(`  ${line}`)
  }
  return EXIT[result.status]
}

/** How long a pipe that says nothing is waited for when the prompt was already given as words. */
const SILENT_STDIN_MS = 3_000

/** What was piped in, or nothing on a terminal. */
export function readPiped(stdin: NodeJS.ReadStream, havePrompt: boolean): Promise<string> {
  if (stdin.isTTY) return Promise.resolve('')
  return new Promise((resolve) => {
    let text = ''
    const done = () => {
      clearTimeout(timer)
      stdin.removeAllListeners('data')
      stdin.pause()
      resolve(text)
    }
    const timer = havePrompt ? setTimeout(done, SILENT_STDIN_MS) : undefined
    stdin.setEncoding('utf8')
    stdin.on('data', (chunk) => {
      clearTimeout(timer)
      text += chunk
    })
    stdin.once('end', done)
    stdin.once('error', done)
  })
}

export const printCommand = leaf('-p', {
  meta: {
    name: 'ramu -p',
    description: 'Run one turn and print the answer. Text piped in is added to the prompt.',
  },
  args: {
    repository: {
      type: 'string',
      alias: 'project',
      valueHint: 'name',
      description: 'The repository (default: the one --cwd is in)',
    },
    cwd: { type: 'string', valueHint: 'dir', description: 'Find the repository by this folder (default: here)' },
    ...CHOICE_ARGS,
    access: {
      type: 'enum',
      options: ACCESS_LEVELS,
      description: 'edits (the default: other actions are refused), auto or full',
    },
    checkout: {
      type: 'enum',
      options: ['current', 'worktree'] as ['current', 'worktree'],
      description: "Work in the repository's folder (the default) or in a new worktree",
    },
    continue: { type: 'boolean', alias: 'c', description: 'Continue the last thread a terminal started here' },
    resume: { type: 'string', alias: 'r', valueHint: 'id', description: 'Continue this thread' },
    'output-format': {
      type: 'enum',
      options: ['text', 'json', 'stream-json'] as ['text', 'json', 'stream-json'],
      description: 'text (the default), json or stream-json',
    },
    'include-partial-messages': { type: 'boolean', description: 'With stream-json: also print text as it arrives' },
    title: { type: 'string', valueHint: 't', description: "The new thread's title" },
    as: { type: 'string', valueHint: 'name', description: 'Who started it, shown on the thread' },
    prompt: { type: 'positional', required: false, valueHint: 'prompt…', description: 'What to ask' },
  },
  variadic: true,
  run: async ({ args }) => {
    const words = args._.join(' ').trim()
    const piped = (await readPiped(process.stdin, Boolean(words))).trim()
    const prompt = [words, piped].filter(Boolean).join('\n\n')
    if (!prompt) fail('Say what to ask: ramu -p "prompt", or pipe it in.')
    if (args.continue && args.resume) fail('Use either --continue or --resume.')
    const abort = new AbortController()
    process.once('SIGINT', () => {
      abort.abort()
      process.once('SIGINT', () => process.exit(EXIT.cancelled))
    })
    let code: number
    try {
      code = await print(
        await localRunHost(),
        {
          prompt,
          format: (args['output-format'] as OutputFormat | undefined) ?? 'text',
          partial: args['include-partial-messages'] as boolean | undefined,
          project: args.repository as string | undefined,
          cwd: (args.cwd as string | undefined) ?? process.cwd(),
          access: args.access as AgentSettings['access'] | undefined,
          checkout: args.checkout as 'current' | 'worktree' | undefined,
          resume: args.resume as string | undefined,
          continue: args.continue as boolean | undefined,
          title: args.title as string | undefined,
          as: args.as as string | undefined,
          ...choiceFrom(args),
        },
        { write: (line) => console.log(line), say: (line) => console.error(line) },
        { signal: abort.signal, caller: thisCaller() },
      )
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
    // The socket to the service would keep the process alive; leave once what was printed is out.
    process.stdout.write('', () => process.exit(code))
  },
})
