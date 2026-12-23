import { REQUEST_KINDS } from '../src/agent/sessionStore'
import { expect, it, vi } from 'vitest'
import type { AgentEvent, AgentTask } from '@ramu/shared/types'
import { AgentTasks, type AgentTasksHost } from '../src/agent/agentTasks'
import { openDb } from '../src/db'
function fixture(initial: AgentTask) {
  let current = initial
  const record = vi.fn((_id: string, event: AgentEvent) => {
    if (event.kind === 'agent') current = event
  })
  const host = {
    task: () => current,
    record,
    syncTaskStatus: () => false,
    get: () => ({ state: 'running' }),
    continueNative: vi.fn(),
    submit: vi.fn(),
    subagentEnded: vi.fn(),
    backgroundCommandEnded: vi.fn(),
  }
  const db = openDb(':memory:')
  return {
    service: new AgentTasks(host as unknown as AgentTasksHost, db),
    record,
    host,
    task: () => current,
    close: () => db.close(),
  }
}
it('does not resurrect a settled helper from late progress; explicit resume starts a new clock', () => {
  const f = fixture({
    agentId: 'a',
    name: 'A',
    status: 'completed',
    endedAt: 20,
    startedAt: 1,
    durationMs: 19,
    recovered: true,
  })
  try {
    f.service.updateTask('parent', 'a', { status: 'running', summary: 'late' })
    expect(f.record).not.toHaveBeenCalled()
    f.service.updateTask('parent', 'a', { status: 'running', resumedAt: 20 })
    expect(f.task()).toMatchObject({ status: 'running', startedAt: 21, resumedAt: 21, recovered: false })
    expect(f.task().endedAt).toBeUndefined()
    expect(f.task().durationMs).toBeUndefined()
  } finally {
    f.close()
  }
})
it('checks helper capabilities again at the server action boundary', async () => {
  const f = fixture({ agentId: 'a', name: 'A', status: 'running', canStop: false, canMessage: false })
  try {
    await expect(f.service.stopTask('parent', 'a')).rejects.toThrow(/cannot be stopped/)
    await expect(f.service.messageTask('parent', 'a', 'message')).rejects.toThrow(/cannot receive messages/)
    expect(f.host.submit).not.toHaveBeenCalled()
  } finally {
    f.close()
  }
})
it('keeps duplicate native request IDs isolated and restores answer routing from saved origins', async () => {
  const { UserRequests } = await import('../src/agent/userRequests')
  const db = openDb(':memory:')
  try {
    const native: AgentEvent = {
      kind: 'permission-request',
      requestId: '1',
      toolName: 'Bash',
      title: 'Approve',
      detail: 'test',
    }
    const first = 'child-a-1'
    const second = 'child-b-1'
    const a = vi.fn(),
      b = vi.fn()
    const saved: Record<string, AgentEvent[]> = {
      parent: [
        { ...native, requestId: first, requestSource: { sessionId: 'a', agentId: 'a', name: 'A', requestId: '1' } },
        { ...native, requestId: second, requestSource: { sessionId: 'b', agentId: 'b', name: 'B', requestId: '1' } },
      ],
      a: [native],
      b: [native],
      unrelated: [],
    }
    const requests = new UserRequests(
      {
        requestEvents: (id: string) => (saved[id] ?? []).filter((event) => REQUEST_KINDS.includes(event.kind)),
        get: () => ({ taskId: 'no-project', provider: 'codex' }),
        runners: new Map([
          ['a', { replyPermission: a }],
          ['b', { replyPermission: b }],
        ]),
      } as unknown as ConstructorParameters<typeof UserRequests>[0],
      db,
    )
    // No in-memory forwarding map: exercise restored ownership from the saved parent events.
    requests.replyPermission('parent', second, true)
    expect(a).not.toHaveBeenCalled()
    expect(b).toHaveBeenCalledWith('1', true)
    requests.replyPermission('parent', first, false)
    expect(a).toHaveBeenCalledWith('1', false)
    expect(() => requests.replyPermission('unrelated', second, true)).toThrow(/does not belong/)
  } finally {
    db.close()
  }
})

it('says a subagent ended by the call that started it, and nothing for a background command', () => {
  const agent = fixture({ agentId: 'a', toolUseId: 'call-1', name: 'A', status: 'running' })
  const command = fixture({ agentId: 'b', toolUseId: 'call-2', name: 'B', status: 'running', taskType: 'local_bash' })
  try {
    agent.service.updateTask('parent', 'a', { summary: 'halfway' })
    expect(agent.host.subagentEnded).not.toHaveBeenCalled()
    agent.service.updateTask('parent', 'a', { status: 'failed' })
    expect(agent.host.subagentEnded).toHaveBeenCalledExactlyOnceWith('call-1')
    command.service.updateTask('parent', 'b', { status: 'completed' })
    expect(command.host.subagentEnded).not.toHaveBeenCalled()
  } finally {
    agent.close()
    command.close()
  }
})
