import { beforeEach, expect, it, vi } from 'vitest'

const saved = new Map<string, string>()
vi.mock('../src/hostStorage', () => {
  const store = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
    key: (index: number) => [...saved.keys()][index] ?? null,
    get length() {
      return saved.size
    },
  }
  return { ownHostStore: () => store, storeForHost: () => store }
})
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))

const { saveJsonDraft } = await import('../src/composer/drafts')
const { parkedDraftKey, takeParkedDraft } = await import('../src/composer/parkedDraft')

beforeEach(() => saved.clear())

it('hands what was left unsent while a thread waited to its conversation, once', () => {
  const file = { id: 'a', name: 'spec.pdf', size: 1, mimeType: 'application/pdf', path: '' }
  saveJsonDraft(parkedDraftKey.text('web'), 'local', 'Also this', (text) => !text)
  saveJsonDraft(parkedDraftKey.files('web'), 'local', [file], (files) => !files.length)
  expect(takeParkedDraft('web', 'local')).toEqual({ text: 'Also this', files: [file] })
  expect(takeParkedDraft('web', 'local')).toEqual({ text: '', files: [] })
})
