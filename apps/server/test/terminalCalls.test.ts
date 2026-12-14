import type { ProcessRoot } from '@ramu/shared/resources'
import { describe, expect, it } from 'vitest'
import { agentThreadOf, terminalCalls } from '../src/background/terminalCalls'
import type { ThreadService } from '../src/background/threads'

const root = (pid: number, taskId: string, kind: 'agent' | 'terminal' | 'command', id: string): ProcessRoot => ({
  pid,
  taskId,
  item: { kind, id, name: id },
})
const roots = () => [root(100, 'agent-thread', 'agent', 's1'), root(200, 'other', 'terminal', 'term-1')]
const taskOf = (id: string) => (id === 's2' ? 'detached-thread' : null)
/** 101 is a child of the agent, 201 of the person's terminal, 300 of neither. */
const processes = async () =>
  [
    [100, 1],
    [101, 100],
    [200, 1],
    [201, 200],
    [300, 1],
  ].map(([pid, ppid]) => ({ pid: pid!, ppid: ppid!, rssBytes: 0, cpu: 0 }))

describe('who a terminal call comes from', () => {
  const who = (pid: number, owner?: string) => agentThreadOf({ pid, owner }, { roots, taskOf }, processes)

  it("is an agent's thread by the process tree, or by the owner its environment names once it left the tree", async () => {
    expect(await who(101)).toBe('agent-thread')
    expect(await who(300, 's2')).toBe('detached-thread')
  })

  it("is the person from their own terminal or shell, even one a thread's terminal opened", async () => {
    expect(await who(201, 's2')).toBeNull()
    expect(await who(300)).toBeNull()
    expect(await who(300, 'term-1')).toBeNull()
  })

  it("lets an agent refuse what a thread asks, and only the person's process approve it", async () => {
    const replies: boolean[] = []
    const call = terminalCalls({
      threads: () => ({}) as ThreadService,
      agentThread: async (caller) => (caller.pid === 101 ? 'agent-thread' : null),
      replyPermission: async (_session, _request, allow) => replies.push(allow),
    })
    const answer = (pid: number, allow: boolean) =>
      call('terminalThreads.answer', [{ sessionId: 's', requestId: 'r', allow, caller: { pid } }])
    await expect(answer(101, true)).rejects.toThrow(/Only the person/)
    await answer(101, false)
    await answer(300, true)
    expect(replies).toEqual([false, true])
  })
})
