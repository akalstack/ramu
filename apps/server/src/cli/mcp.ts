// `ramu mcp serve`: Ramu's threads as MCP tools over stdio, for other agents and editors.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { modelHandle } from '@ramu/shared/chat/modelChoice'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { AgentSettings, Project, ProviderCatalog } from '@ramu/shared/types'
import { defineCommand } from 'citty'
import { z } from 'zod'
import { runtimeVersion } from '../build'
import { acceptOldToolNames } from '../agent/toolRegistry'
import { ACCESS_LEVELS, CHOICE_ARGS, EFFORTS, choiceFrom } from './print'
import { localRunHost, projectDirectories, thisCaller } from './runHost'
import { leaf } from './shared'
import { WORKING, type RunHost, type ThreadChoice, type ThreadInfo } from './turn'

/** The longest one `get_thread` call waits: MCP clients commonly give up on a tool call after 60 seconds. */
const MAX_WAIT_SECONDS = 45

export interface McpOptions {
  /** The most access threads it starts get, and continued threads may already have. */
  limit: AgentSettings['access']
  cwd: string
  choice?: ThreadChoice
  project?: string
  caller?: { pid: number; owner?: string }
  version?: string
}

const rank = (access: AgentSettings['access']) => ACCESS_LEVELS.indexOf(access)

export function ramuMcpServer(host: RunHost, options: McpOptions): McpServer {
  const server = new McpServer({ name: 'ramu', version: options.version ?? '0' })
  acceptOldToolNames(server)
  const who = options.caller ? { caller: options.caller } : {}

  const tool = <T extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: T,
    run: (input: z.infer<z.ZodObject<T>>) => Promise<unknown>,
  ) => {
    const inputSchema: z.ZodRawShape = shape
    server.registerTool(name, { description, inputSchema }, async (input) => {
      try {
        const value = await run(input as z.infer<z.ZodObject<T>>)
        return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] }
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        return { isError: true, content: [{ type: 'text' as const, text }] }
      }
    })
  }

  tool('list_repositories', 'The repositories on this computer that a thread can work in.', {}, async () =>
    (await host.call<Project[]>('projects.list')).map((project) => ({
      name: project.name,
      folder: project.root,
      ...(project.description ? { description: project.description } : {}),
    })),
  )

  tool('list_models', 'The agents and models threads can run on here.', {}, async () =>
    (await host.call<ProviderCatalog[]>('agent.catalog')).map((catalog) => ({
      provider: catalog.provider,
      ...(catalog.error ? { unavailable: true } : {}),
      models: catalog.models
        .filter((model) => !model.isLegacy)
        .map((model) => ({
          model: modelHandle(model),
          name: model.name,
          efforts: model.efforts,
          ...(model.isDefault ? { default: true } : {}),
        })),
    })),
  )

  tool(
    'start_thread',
    'Start a Ramu thread: a coding agent that works on its own in a repository. Returns at once with its threadId; read the answer with get_thread.',
    {
      prompt: z.string().min(1).max(100_000).describe('The whole task: the new agent sees only this.'),
      repository: z
        .string()
        .max(200)
        .optional()
        .describe('A name from list_repositories; default: this folder’s repository.'),
      title: z.string().max(200).optional(),
      provider: z.enum(AGENT_PROVIDERS).optional(),
      model: z.string().max(200).optional().describe('A model from list_models.'),
      effort: z.enum(EFFORTS).optional(),
      access: z
        .enum(ACCESS_LEVELS)
        .optional()
        .describe(`At most ${options.limit}, which is also the default. The person sets it.`),
      checkout: z.enum(['current', 'worktree']).optional(),
    },
    async ({ repository, ...input }) => {
      const access = input.access ?? options.limit
      if (rank(access) > rank(options.limit))
        throw new Error(`This server starts threads with access ${options.limit} at most. The person can raise it.`)
      const project = repository ?? options.project
      const started = await host.call<{ taskId: string; title: string; error?: string; note?: string }>(
        'terminalThreads.start',
        [
          {
            ...options.choice,
            ...input,
            access,
            ...(project ? { project } : { directories: projectDirectories(options.cwd) }),
            ...who,
          },
        ],
      )
      if (!started.taskId || started.error) throw new Error(started.error ?? 'The thread did not start.')
      return { threadId: started.taskId, title: started.title, ...(started.note ? { note: started.note } : {}) }
    },
  )

  tool(
    'send_message',
    'Send a thread its next message. One that is still working reads it after its current turn.',
    { threadId: z.string().min(1).max(100), message: z.string().min(1).max(100_000) },
    async ({ threadId, message }) => {
      const info = await host.call<ThreadInfo>('terminalThreads.get', [threadId])
      if (info.access && rank(info.access) > rank(options.limit))
        throw new Error(`That thread has ${info.access} access, more than this server may use.`)
      if (info.state === 'running') {
        await host.call('terminalThreads.message', [threadId, message, ...(options.caller ? [options.caller] : [])])
        return { threadId, queued: true }
      }
      await host.call('terminalThreads.continue', [{ threadId, text: message, limit: options.limit, ...who }])
      return { threadId, sent: true }
    },
  )

  tool(
    'get_thread',
    'A thread’s state and latest reply. With waitSeconds it first waits for the thread to finish or need the person.',
    {
      threadId: z.string().min(1).max(100),
      waitSeconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional(),
    },
    async ({ threadId, waitSeconds }) => {
      const deadline = Date.now() + (waitSeconds ?? 0) * 1000
      let info = await host.call<ThreadInfo & { waitingOn?: unknown }>('terminalThreads.get', [threadId])
      while ((info.state === 'running' || info.state === 'starting') && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000, deadline - Date.now())))
        info = await host.call('terminalThreads.get', [threadId])
      }
      return {
        threadId,
        title: info.title,
        repository: info.project,
        state: info.state,
        done: !WORKING.has(info.state),
        ...(info.latest ? { reply: info.latest } : {}),
        ...(info.error ? { error: info.error } : {}),
        ...(info.waitingOn ? { waitingOn: info.waitingOn, note: 'The person answers this in Ramu.' } : {}),
      }
    },
  )
  return server
}

const serve = leaf('mcp serve', {
  meta: { name: 'serve', description: 'Serve Ramu as an MCP server over stdio' },
  args: {
    access: {
      type: 'enum',
      options: ACCESS_LEVELS,
      description: 'The most access its threads get: edits (default), auto or full',
    },
    repository: {
      type: 'string',
      alias: 'project',
      valueHint: 'name',
      description: 'The default repository (default: the one here)',
    },
    ...CHOICE_ARGS,
  },
  run: async ({ args }) => {
    const server = ramuMcpServer(await localRunHost(), {
      limit: (args.access as AgentSettings['access'] | undefined) ?? 'edits',
      cwd: process.cwd(),
      choice: choiceFrom(args),
      project: args.repository as string | undefined,
      caller: thisCaller(),
      version: runtimeVersion(process.argv[1] ?? ''),
    })
    const transport = new StdioServerTransport()
    // The client closing its end is how a stdio server is told to stop.
    process.stdin.once('end', () => process.exit(0))
    await server.connect(transport)
  },
})

export const mcpCommand = defineCommand({
  meta: { name: 'mcp', description: 'Use Ramu from other agents over MCP' },
  subCommands: { serve },
})
