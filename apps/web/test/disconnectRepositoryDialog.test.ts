import { beforeEach, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import type { Repository } from '@ramu/shared/types'
import type { RepositoryUse } from '@ramu/shared/workspace/repositoryRemoval'

interface DialogProps {
  confirmLabel: string
  error: string | null
  children: unknown
  onConfirm: () => void
}
interface TestNode {
  type?: unknown
  props?: { children?: unknown; onClick?: () => void }
}
const state = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  invoke: vi.fn(),
  refresh: vi.fn(async () => {}),
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (initial: unknown) => {
    const i = state.cursor++
    if (!(i in state.slots)) state.slots[i] = initial
    return [state.slots[i], (value: unknown) => void (state.slots[i] = value)]
  },
}))
vi.mock('../src/Menu', () => ({ Dialog: 'dialog' }))
vi.mock('@/components/row-button', () => ({ RowButton: 'row' }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ status: 'connected', invoke: state.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ refresh: state.refresh }) }))
vi.mock('../src/workspace/threadListMotion', () => ({ animateThreadListChange: (run: () => unknown) => run() }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string> = {}) => text.replace('{0}', values['0'] ?? '{0}'),
}))
import { DisconnectRepositoryDialog, readRepositoryUses } from '../src/workspace/DisconnectRepositoryDialog'

const use = (id: string, hold: RepositoryUse['hold'] = null): RepositoryUse => ({
  id,
  name: id,
  threads: [{ id: `t-${id}`, title: `Thread ${id}` }],
  branch: `ramu/${id}`,
  hold,
})
const openThread = vi.fn()
const onClose = vi.fn()
function render(uses: RepositoryUse[]) {
  state.cursor = 0
  return DisconnectRepositoryDialog({
    repo: { id: 'r1', name: 'backend' } as Repository,
    uses,
    openThread,
    onClose,
  }) as ReactElement<DialogProps>
}
const nodes = (node: unknown): TestNode[] => {
  if (Array.isArray(node)) return node.flatMap(nodes)
  const element = node as TestNode | null
  return element && typeof element === 'object' ? [element, ...nodes(element.props?.children)] : []
}
const text = (node: unknown): string => {
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(text).join(' ')
  return text((node as TestNode | null)?.props?.children ?? '')
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  vi.clearAllMocks()
  state.slots = []
  state.invoke.mockReset()
})

it('names the threads and disconnects exactly the copies shown', async () => {
  state.invoke.mockResolvedValue(undefined)
  const dialog = render([use('a'), use('b')])
  expect(dialog.props.confirmLabel).toBe('Disconnect')
  expect(text(dialog)).toContain('Thread a')
  expect(text(dialog)).toContain('Branch ramu/b stays')
  dialog.props.onConfirm()
  await settled()
  expect(state.invoke.mock.calls).toEqual([['repos.remove', 'r1', { detach: ['a', 'b'] }]])
  expect(onClose).toHaveBeenCalled()
})

it('opens a held thread and looks again instead of removing anything', async () => {
  const uses = [use('a'), use('b', 'changes')]
  const dialog = render(uses)
  expect(dialog.props.confirmLabel).toBe('Check again')
  nodes(dialog).filter((node) => node.type === 'row')[1]!.props!.onClick!()
  expect(openThread).toHaveBeenCalledWith('t-b')
  state.invoke.mockResolvedValue([use('a'), use('b')])
  dialog.props.onConfirm()
  await settled()
  expect(state.invoke.mock.calls).toEqual([['repos.removalReview', 'r1']])
  expect(render(uses).props.confirmLabel).toBe('Disconnect')
})

it('shows what changed when the host refuses, without removing on its own', async () => {
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'repos.remove') throw new Error('The threads that use this repository changed. Review them again.')
    return [use('a'), use('c', 'working')]
  })
  render([use('a')]).props.onConfirm()
  await settled()
  const dialog = render([use('a')])
  expect(dialog.props.error).toContain('Review them again')
  expect(text(dialog)).toContain('Thread c')
  expect(onClose).not.toHaveBeenCalled()
})

it('leaves the refusal to a host too old to review, and passes other failures on', async () => {
  await expect(
    readRepositoryUses(() => Promise.reject(new Error('Unknown method repos.removalReview')), 'r1'),
  ).resolves.toEqual([])
  await expect(readRepositoryUses(() => Promise.reject(new Error('Offline')), 'r1')).rejects.toThrow('Offline')
})
