import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { viewKey } from '../src/workspace/workspaceModel'
import { openComputer } from '../src/chat/openComputer'

it('keeps one computer tab and one test device tab per workspace, apart from the browser', () => {
  const computer = viewKey({ kind: 'screen', screen: 'computer' })
  expect(viewKey({ kind: 'screen', screen: 'computer' })).toBe(computer)
  expect(viewKey({ kind: 'screen', screen: 'device' })).not.toBe(computer)
  expect(viewKey({ kind: 'browser' }).startsWith('browser:')).toBe(true)
})

const events: { type: string; detail: unknown }[] = []
beforeEach(() => {
  events.length = 0
  vi.stubGlobal('window', {
    dispatchEvent: (event: CustomEvent) => events.push({ type: event.type, detail: event.detail }),
  })
})
afterEach(() => vi.unstubAllGlobals())

const host =
  (status: { enabled: boolean } | null, session: { runtime: { id: string } } | null) =>
  async (method: string): Promise<unknown> =>
    method === 'computer.status' ? status : session

it('opens a shared computer as its tab from the Computer button and shortcut', async () => {
  const openView = vi.fn()
  await openComputer(host({ enabled: true }, { runtime: { id: 'local' } }), { openView }, 't')
  expect(openView).toHaveBeenCalledWith('t', { kind: 'screen', screen: 'computer' })
  expect(events).toEqual([])
})

it('offers the grant, or Settings when computer use is off, while only a test device is shared', async () => {
  const openView = vi.fn()
  await openComputer(host({ enabled: true }, { runtime: { id: 'test-device:t' } }), { openView }, 't')
  await openComputer(host({ enabled: false }, null), { openView }, 't')
  expect(openView).not.toHaveBeenCalled()
  expect(events).toEqual([
    { type: 'ramu:open-computer', detail: { taskId: 't' } },
    { type: 'ramu:settings', detail: { section: 'computer' } },
  ])
})
