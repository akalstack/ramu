// `ramu acp`: Ramu as an Agent Client Protocol agent over stdio, so an editor can drive a Ramu thread.
// https://agentclientprotocol.com
import {
  PROTOCOL_VERSION,
  RequestError,
  agent,
  methods,
  ndJsonStream,
  type AgentContext,
  type ContentBlock,
  type RequestPermissionResponse,
  type SessionUpdate,
} from '@agentclientprotocol/sdk'
import { questionKey } from '@ramu/shared/chat/questions'
import type { AgentEvent, AgentSettings } from '@ramu/shared/types'
import { randomUUID } from 'node:crypto'
import { Readable, Writable } from 'node:stream'
import { runtimeVersion } from '../build'
import { ACCESS_LEVELS, CHOICE_ARGS, choiceFrom } from './print'
import { localRunHost, projectDirectories, thisCaller } from './runHost'
import { leaf } from './shared'
import {
  runTurn,
  type RunHost,
  type ThreadChoice,
  type ThreadInfo,
  type TurnHandlers,
  type TurnRequest,
  type TurnResult,
} from './turn'

export interface AcpOptions {
  /** The access its threads get, and the most a loaded thread may already have. */
  access: AgentSettings['access']
  choice?: ThreadChoice
  project?: string
  caller?: { pid: number; owner?: string }
  version?: string
  log?: (line: string) => void
  checkMs?: number
}

interface Session {
  cwd: string
  threadId?: string
  turn?: AbortController
  asked?: { sessionId: string; requestId: string; keys: string[] }
}

const promptText = (blocks: ContentBlock[]) =>
  blocks
    .map((block) => {
      if (block.type === 'text') return block.text
      if (block.type === 'resource_link') return `@${block.uri.replace(/^file:\/\//, '')}`
      if (block.type === 'resource' && 'text' in block.resource)
        return `Contents of ${block.resource.uri}:\n\n${block.resource.text}`
      return ''
    })
    .filter(Boolean)
    .join('\n\n')

const text = (value: string) => ({ type: 'text' as const, text: value })

/** What a recorded event shows an ACP client, besides replies and thoughts, which arrive as they are written. */
export function toolUpdate(event: AgentEvent): SessionUpdate | null {
  if (event.kind === 'tool-use')
    return {
      sessionUpdate: 'tool_call',
      toolCallId: event.toolUseId,
      title: event.title ?? (event.summary || event.name),
      kind: event.toolKind ?? 'other',
      status: event.status ?? 'in_progress',
      ...(event.locations ? { locations: event.locations } : {}),
    }
  if (event.kind === 'tool-result' && !event.running)
    return {
      sessionUpdate: 'tool_call_update',
      toolCallId: event.toolUseId,
      status: event.isError ? 'failed' : 'completed',
      content: [{ type: 'content', content: text(event.summary) }],
    }
  if (event.kind === 'plan') return { sessionUpdate: 'plan', entries: event.entries }
  return null
}

export function ramuAcpAgent(host: RunHost, options: AcpOptions) {
  const sessions = new Map<string, Session>()
  const log = options.log ?? (() => {})

  const open = (sessionId: string) => {
    const session = sessions.get(sessionId)
    if (!session) throw RequestError.resourceNotFound(sessionId)
    return session
  }

  const handlers = (client: AgentContext, sessionId: string): TurnHandlers => {
    const update = (value: SessionUpdate) => {
      void client.notify(methods.client.session.update, { sessionId, update: value }).catch(() => {})
    }
    return {
      delta: (kind, messageId, added, agentId) => {
        if (agentId) return
        update({
          sessionUpdate: kind === 'text' ? 'agent_message_chunk' : 'agent_thought_chunk',
          content: text(added),
          messageId,
        })
      },
      event: (event) => {
        const value = toolUpdate(event)
        if (value) update(value)
      },
      permission: async (asked) => {
        const response = await client.request<RequestPermissionResponse>(methods.client.session.requestPermission, {
          sessionId,
          toolCall: {
            toolCallId: asked.toolUseId ?? asked.requestId,
            title: asked.title,
            status: 'pending',
            content: [{ type: 'content', content: text(asked.detail) }],
          },
          options: [
            { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
            { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
          ],
        })
        if (response.outcome.outcome !== 'selected') return 'wait'
        return response.outcome.optionId === 'allow' ? 'allow' : 'deny'
      },
      note: (line) => update({ sessionUpdate: 'agent_message_chunk', content: text(`${line}\n`) }),
    }
  }

  const say = (client: AgentContext, sessionId: string, line: string) =>
    client.notify(methods.client.session.update, {
      sessionId,
      update: { sessionUpdate: 'agent_message_chunk', content: text(line) },
    })

  /** The next step of the conversation: a new thread, its next message, or the answer to what it asked. */
  const requestFor = (sessionId: string, session: Session, prompt: string): TurnRequest => {
    const { asked, threadId } = session
    if (asked && threadId)
      return {
        kind: 'answer',
        threadId,
        sessionId: asked.sessionId,
        requestId: asked.requestId,
        answers: Object.fromEntries(asked.keys.map((key) => [key, prompt])),
      }
    if (threadId) return { kind: 'continue', threadId, prompt, limit: options.access }
    return {
      kind: 'start',
      prompt,
      ...options.choice,
      access: options.access,
      session: sessionId,
      // The editor shows the files in its own folder, so the thread works there when it can.
      checkout: 'current',
      ...(options.project ? { project: options.project } : { directories: projectDirectories(session.cwd) }),
    }
  }

  const replay = async (client: AgentContext, sessionId: string, threadSession: string) => {
    const events = await host.call<AgentEvent[]>('agent.events', [threadSession])
    for (const event of events) {
      if ('agentId' in event && event.agentId) continue
      let value: SessionUpdate | null = toolUpdate(event)
      if (event.kind === 'user') value = { sessionUpdate: 'user_message_chunk', content: text(event.text) }
      else if (event.kind === 'text')
        value = { sessionUpdate: 'agent_message_chunk', content: text(event.text), messageId: event.messageId }
      if (value) await client.notify(methods.client.session.update, { sessionId, update: value })
    }
  }

  return agent({ name: 'ramu' })
    .onRequest(methods.agent.initialize, () => ({
      protocolVersion: PROTOCOL_VERSION,
      agentInfo: { name: 'ramu', title: 'Ramu', version: options.version ?? '0' },
      agentCapabilities: { loadSession: true, promptCapabilities: { embeddedContext: true } },
      authMethods: [],
    }))
    .onRequest(methods.agent.session.new, ({ params }) => {
      if (params.mcpServers.length)
        log('MCP servers from the client are not used: a Ramu thread has the servers set up in Ramu.')
      const sessionId = randomUUID()
      sessions.set(sessionId, { cwd: params.cwd })
      return { sessionId }
    })
    .onRequest(methods.agent.session.load, async ({ params, client }) => {
      const threadId = await host.call<string | null>('terminalThreads.session', [params.sessionId])
      if (!threadId) throw RequestError.resourceNotFound(params.sessionId)
      const info = await host.call<ThreadInfo>('terminalThreads.get', [threadId])
      sessions.set(params.sessionId, { cwd: params.cwd, threadId })
      if (info.sessionId) await replay(client, params.sessionId, info.sessionId)
      return {}
    })
    .onRequest(methods.agent.session.prompt, async ({ params, client, signal }) => {
      const session = open(params.sessionId)
      if (session.turn) throw RequestError.invalidParams(undefined, 'This session is already answering.')
      const prompt = promptText(params.prompt)
      if (!prompt) throw RequestError.invalidParams(undefined, 'The prompt has no text.')
      const turn = (session.turn = new AbortController())
      const cancel = () => turn.abort()
      signal.addEventListener('abort', cancel)
      let result: TurnResult
      try {
        const request = requestFor(params.sessionId, session, prompt)
        const notes = handlers(client, params.sessionId)
        result = await runTurn(
          host,
          request,
          {
            ...notes,
            started: (info) => {
              session.threadId = info.threadId
            },
          },
          { signal: turn.signal, caller: options.caller, checkMs: options.checkMs },
        )
      } catch (error) {
        throw RequestError.internalError(undefined, error instanceof Error ? error.message : String(error))
      } finally {
        signal.removeEventListener('abort', cancel)
        session.turn = undefined
      }
      session.threadId = result.threadId
      session.asked = undefined
      if (result.status === 'cancelled') return { stopReason: 'cancelled' as const }
      if (result.status === 'error') throw RequestError.internalError(undefined, result.error)
      if (result.status === 'needs-input') {
        const { question } = result
        if (question && result.sessionId) {
          session.asked = {
            sessionId: result.sessionId,
            requestId: question.requestId,
            keys: question.questions.map(questionKey),
          }
          const asked = question.questions.map((entry) =>
            [entry.question, ...entry.options.map((option) => `- ${option.label}`)].join('\n'),
          )
          await say(client, params.sessionId, `\n${asked.join('\n\n')}\n\nReply with your answer.`)
        } else await say(client, params.sessionId, `\nThis waits for you in Ramu:\n${result.waitingOn.join('\n')}`)
      }
      return { stopReason: 'end_turn' as const }
    })
    .onNotification(methods.agent.session.cancel, ({ params }) => {
      sessions.get(params.sessionId)?.turn?.abort()
    })
}

export const acpCommand = leaf('acp', {
  meta: { name: 'acp', description: 'Serve Ramu as an Agent Client Protocol agent over stdio' },
  args: {
    access: {
      type: 'enum',
      options: ACCESS_LEVELS,
      description: 'What its threads may do without asking: edits (default), auto or full',
    },
    repository: {
      type: 'string',
      alias: 'project',
      valueHint: 'name',
      description: "The repository (default: the editor's folder)",
    },
    ...CHOICE_ARGS,
  },
  run: async ({ args }) => {
    const connection = ramuAcpAgent(await localRunHost(), {
      access: (args.access as AgentSettings['access'] | undefined) ?? 'edits',
      choice: choiceFrom(args),
      project: args.repository as string | undefined,
      caller: thisCaller(),
      version: runtimeVersion(process.argv[1] ?? ''),
      log: (line) => console.error(`ramu: ${line}`),
    }).connect(
      ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>),
    )
    await connection.closed
    process.exit(0)
  },
})
