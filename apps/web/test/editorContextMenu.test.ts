import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  copied: [] as string[],
  clipboard: 'pasted code',
  errors: [] as string[],
}))
vi.mock('monaco-editor/editor/editor.api.js', () => ({ editor: { EditorOption: { readOnly: 'readOnly' } } }))
vi.mock('../src/Menu', () => ({ ContextMenu: () => null, afterMenuCloses: (open: () => void) => open() }))
vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys }))
vi.mock('../src/i18n', () => ({ t: (text: string) => text }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: (message: string) => state.errors.push(message) }))
vi.mock('../src/ipc', () => ({
  copyText: async (text: string) => {
    state.copied.push(text)
  },
  invoke: async (method: string) => {
    if (method !== 'clipboard.readText') throw new Error(`Unexpected ${method}`)
    return state.clipboard
  },
}))
import type * as monaco from 'monaco-editor/editor/editor.api.js'
import { editorMenuItems } from '../src/editor/EditorContextMenu'

const selection = { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 5 }
function fakeEditor({ selected = 'code', readOnly = false } = {}) {
  let version = 1
  const edits: string[] = []
  const triggered: string[] = []
  const model = {
    getVersionId: () => version,
    getValueInRange: () => selected,
    getFullModelRange: () => 'all',
  }
  const editor = {
    getModel: () => model,
    getSelection: () => selection,
    getOption: () => readOnly,
    pushUndoStop: () => {},
    executeEdits: (_source: string, operations: { text: string }[]) => edits.push(...operations.map((op) => op.text)),
    trigger: (_source: string, id: string) => triggered.push(id),
    setSelection: (range: unknown) => triggered.push(`select:${String(range)}`),
    getAction: (id: string) => ({ run: async () => triggered.push(id) }),
  }
  return {
    editor: editor as unknown as monaco.editor.ICodeEditor,
    edits,
    triggered,
    change: () => version++,
  }
}
const keys = (items: ReturnType<typeof editorMenuItems>) =>
  items.map((item) => (item.separator ? '-' : item.key)).join(' ')
const choose = async (items: ReturnType<typeof editorMenuItems>, key: string) => {
  const item = items.find((entry) => entry.key === key)
  if (!item || item.separator || item.heading !== undefined) throw new Error(`No ${key}`)
  item.onSelect?.()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  state.copied = []
  state.errors = []
})

it('offers review comments and copy in a read-only diff without edit actions', async () => {
  const comment = vi.fn()
  const items = editorMenuItems(fakeEditor({ readOnly: true }).editor, comment)
  expect(keys(items)).toBe('comment - copy select-all - find')
  await choose(items, 'comment')
  expect(comment).toHaveBeenCalled()
})

it('lists the edit actions in an editable file and disables Cut and Copy without a selection', () => {
  const items = editorMenuItems(fakeEditor({ selected: '' }).editor)
  expect(keys(items)).toBe('undo redo - cut copy paste select-all - find')
  const disabled = items.filter((item) => !item.separator && item.heading === undefined && item.disabled)
  expect(disabled.map((item) => item.key)).toEqual(['cut', 'copy'])
})

it('copies before it cuts, and pastes the clipboard over the selection', async () => {
  const fake = fakeEditor()
  await choose(editorMenuItems(fake.editor), 'cut')
  expect(state.copied).toEqual(['code'])
  await choose(editorMenuItems(fake.editor), 'paste')
  expect(fake.edits).toEqual(['', 'pasted code'])
})

it('leaves a file that changed while the menu was open untouched', async () => {
  const fake = fakeEditor()
  const items = editorMenuItems(fake.editor)
  fake.change()
  await choose(items, 'paste')
  expect(fake.edits).toEqual([])
  expect(state.errors).toEqual(['The file changed while the menu was open. Try the edit again.'])
})

it('runs undo, select all and find in the editor', async () => {
  const fake = fakeEditor()
  const items = editorMenuItems(fake.editor)
  for (const key of ['undo', 'redo', 'select-all', 'find']) await choose(items, key)
  expect(fake.triggered).toEqual(['undo', 'redo', 'select:all', 'actions.find'])
})
