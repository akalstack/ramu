import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings } from '@ramu/shared/types'
import { registerRamuChatHandlers } from '../src/ipc/handlers/ramuChat'
import type { HandlerContext } from '../src/ipc/types'

describe('ramuChat.startThread', () => {
  it('starts a thread in the named project on the chat’s model, as Ramu’s, with no turn of the chat', async () => {
    const calls: unknown[][] = []
    const chosen: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, model: 'picked-in-the-box' }
    const ctx = {
      ramuChat: { ensure: async () => ({ taskId: 'chat', folder: '/ramu' }) },
      agents: { list: () => [{ id: 'chat-session', settings: chosen }] },
      threads: {
        startForRamu: async (...args: unknown[]) => {
          calls.push(args)
          return { taskId: 'new-thread', sessionId: 'new-session', continued: false }
        },
      },
      routines: { find: () => null },
    } as unknown as HandlerContext
    const handlers = registerRamuChatHandlers(ctx)
    const handler = handlers['ramuChat.startThread']!
    const args = handler.args.parse(['project-1', '  Add a dark mode toggle\nwith a test  '])
    const first = await (handler.run as (...a: unknown[]) => Promise<unknown>)(...args)
    await (handler.run as (...a: unknown[]) => Promise<unknown>)(...args)
    expect(first).toEqual({ taskId: 'new-thread', sessionId: 'new-session' })
    const [chat, request, settings] = calls[0] as [unknown, Record<string, string>, AgentSettings]
    expect(chat).toEqual({ taskId: 'chat', sessionId: 'chat-session' })
    expect(request).toMatchObject({
      projectId: 'project-1',
      title: 'Add a dark mode toggle',
      prompt: 'Add a dark mode toggle\nwith a test',
    })
    expect(settings.model).toBe('picked-in-the-box')
    // Each start is its own thread: the person named the project, so nothing continues an earlier one.
    expect((calls[1] as [unknown, Record<string, string>])[1]!.subject).not.toBe(request.subject)
    expect(() => handler.args.parse(['project-1', '   '])).toThrow()
  })

  it('starts the thread from a topic’s own chat when sent from its tab, and refuses a closed topic', async () => {
    const calls: unknown[][] = []
    const ctx = {
      ramuChat: { ensure: async () => ({ taskId: 'chat', folder: '/ramu' }) },
      ramuTopics: { open: (id: string) => (id === 'billing' ? { id, taskId: 'billing-chat' } : null) },
      agents: {
        list: (taskId: string) => [{ id: `${taskId}-session`, settings: DEFAULT_AGENT_SETTINGS }],
      },
      threads: {
        startForRamu: async (...args: unknown[]) => {
          calls.push(args)
          return { taskId: 'new-thread', sessionId: 'new-session', continued: false }
        },
      },
      routines: { find: () => null },
    } as unknown as HandlerContext
    const handler = registerRamuChatHandlers(ctx)['ramuChat.startThread']!
    const run = handler.run as (...a: unknown[]) => Promise<unknown>
    await run(...handler.args.parse(['project-1', 'Refund flow', 'billing']))
    expect(calls[0]![0]).toEqual({ taskId: 'billing-chat', sessionId: 'billing-chat-session' })
    await expect(run(...handler.args.parse(['project-1', 'Refund flow', 'closed']))).rejects.toThrow('closed')
    expect(calls).toHaveLength(1)
  })
})
