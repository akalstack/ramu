import { beforeEach, expect, it, vi } from 'vitest'
import type { MemoryImportNote } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as any[],
  effects: [] as (() => void)[],
  invoke: vi.fn(),
}))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: (value: unknown) => {
    const index = state.cursor++
    if (!(index in state.slots)) state.slots[index] = value
    return [
      state.slots[index],
      (next: unknown) => {
        state.slots[index] =
          typeof next === 'function' ? (next as (value: unknown) => unknown)(state.slots[index]) : next
      },
    ]
  },
  useMemo: (run: () => unknown) => run(),
  useEffect: (run: () => void) => {
    const index = state.cursor++
    if (!state.slots[index]) state.effects.push(run)
    state.slots[index] = true
  },
}))
vi.mock('../src/connectors/hostWork', () => ({ useLeavable: () => ({ open: () => true, failedLater: () => false }) }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/Menu', () => ({ Dialog: 'Dialog', Dropdown: 'Dropdown' }))
vi.mock('@/components/desktop-button', () => ({ Button: 'Button' }))
vi.mock('@/components/row-button', () => ({ RowButton: 'RowButton' }))
vi.mock('@/components/desktop-checkbox', () => ({ Checkbox: 'Checkbox' }))
vi.mock('@/components/desktop-input', () => ({ Input: 'Input' }))
import { MemoryImport } from '../src/memory/MemoryImport'

type Node = { type?: unknown; props: Record<string, any> }
const nodes = (value: unknown): Node[] => {
  if (Array.isArray(value)) return value.flatMap(nodes)
  if (!value || typeof value !== 'object' || !('props' in value)) return []
  const node = value as Node
  return [node, ...nodes(node.props.children), ...nodes(node.props.footerLeading)]
}
const render = () => {
  state.cursor = 0
  const tree = nodes(
    MemoryImport({ projects: [{ id: 'p1', name: 'Shop' }], invoke: state.invoke as never, onClose() {} }),
  )
  for (const effect of state.effects.splice(0)) effect()
  return tree
}
const settle = () => new Promise((resolve) => setTimeout(resolve))
const dialog = (tree = render()) => tree.find((node) => node.type === 'Dialog')!.props
const note = (title: string, group: string | null, projectId: string | null = null): MemoryImportNote => ({
  group,
  projectId,
  kind: 'project',
  title,
  content: `${title} text`,
  tags: [],
})
let answers: Record<string, unknown>

beforeEach(() => {
  state.slots = []
  state.effects = []
  answers = {
    'memory.importSources': [{ tool: 'engram', path: '/home/.engram/engram.db' }],
    'memory.importPreview': {
      notes: [note('Everywhere', null), note('Here', 'shop', 'p1'), note('Unknown', 'other')],
      existing: 2,
      secrets: 1,
      more: 0,
    },
    'memory.import': { added: 2, existing: 0 },
  }
  state.invoke = vi.fn(async (method: string) => {
    if (answers[method] instanceof Error) throw answers[method]
    return answers[method]
  })
})

it('saves only the notes chosen, and a project’s only once it has a place', async () => {
  render()
  await settle()
  render()
    .find((node) => node.type === 'RowButton')!
    .props.onClick()
  await settle()
  expect(state.invoke).toHaveBeenCalledWith('memory.importPreview', { tool: 'engram' })
  let tree = render()
  expect(dialog(tree)).toMatchObject({ title: 'Review memories from Engram', confirmLabel: 'Import 2' })
  const places = () => tree.filter((node) => node.type === 'Dropdown')
  expect(places().map((node) => node.props.value)).toEqual(['everywhere', 'p1', 'nowhere'])

  places()[2]!.props.onChange('p1')
  tree = render()
  expect(dialog(tree).confirmLabel).toBe('Import 3')
  // Unticking a group leaves out every note in it.
  tree.find((node) => node.props['aria-label'] === 'Import every memory in shop')!.props.onCheckedChange(false)
  tree = render()
  dialog(tree).onConfirm()
  await settle()
  expect(state.invoke).toHaveBeenLastCalledWith('memory.import', 'engram', [
    { projectId: null, kind: 'project', title: 'Everywhere', content: 'Everywhere text', tags: [] },
    { projectId: 'p1', kind: 'project', title: 'Unknown', content: 'Unknown text', tags: [] },
  ])
  expect(dialog()).toMatchObject({ title: 'Memories imported', cancellable: false })
})

it('keeps the path typed when it cannot be read, and says when the host is too old', async () => {
  answers['memory.importSources'] = new Error('Unknown method memory.importSources')
  render()
  await settle()
  expect(dialog()).toMatchObject({
    error: 'This host runs an older Ramu that can’t do this yet. Update it, or restart its service.',
    confirmDisabled: true,
  })

  const input = () => render().find((node) => node.type === 'Input')!.props
  input().onChange({ target: { value: ' /tmp/notes.json ' } })
  answers['memory.importPreview'] = new Error('There is no file or folder at this path.')
  dialog().onConfirm()
  await settle()
  expect(state.invoke).toHaveBeenLastCalledWith('memory.importPreview', { tool: 'file', path: '/tmp/notes.json' })
  expect(dialog().error).toBe('There is no file or folder at this path.')
  expect(input().value).toBe(' /tmp/notes.json ')
})
