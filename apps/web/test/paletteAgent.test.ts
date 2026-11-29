import { expect, it, vi } from 'vitest'

vi.mock('../src/i18n', () => ({
  t: (text: string, args: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(args[key] ?? '')),
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/NewThread', () => ({ titleFrom: (text: string) => text }))
vi.mock('../src/editor/FileIcon', () => ({ FileIcon: () => null }))
vi.mock('../src/workspace/workspace', () => ({ isWorkspaceCtx: () => false, isWorktreeCtx: () => false }))
const { agentSource } = await import('../src/palette/builtinSources')

async function ask(views: object[], call = vi.fn()) {
  const send = vi.fn()
  const keep = vi.fn()
  const ws = {
    taskUi: { task: { activeAgentViewId: 'view', views } },
    activateView: vi.fn(),
    openView: vi.fn(),
    projectOf: () => ({ id: 'project' }),
  }
  const source = agentSource(ws as never, 'task', {} as never, { call: call as never, send, keep })
  const found = await source.query('Fix it', { signal: new AbortController().signal, limit: 1, mode: 'all' })
  if (!found || !('results' in found)) throw new Error('Expected one batch.')
  return { run: found.results![0]!.run, send, keep, call, ws }
}

it('hands a message for the open thread to the outbox, which shows and keeps it', async () => {
  const { run, send, call, ws } = await ask([{ id: 'view', kind: 'agent', sessionId: 's' }])
  await run()
  expect(send).toHaveBeenCalledWith('s', 'Fix it')
  expect(ws.activateView).toHaveBeenCalledWith('task', 'view')
  expect(call).not.toHaveBeenCalled()
})

it('keeps the words of a thread that did not start', async () => {
  const { run, keep } = await ask([], vi.fn().mockRejectedValue(new Error('The host went away.')))
  await expect(run()).rejects.toThrow('The host went away. Your message is kept in the new thread box.')
  expect(keep).toHaveBeenCalledWith('project', 'Fix it')
})
