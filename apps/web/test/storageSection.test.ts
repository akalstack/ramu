import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { StorageItem } from '@ramu/shared/storage'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/ipc', () => ({ invokeOn: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))

const { FreeUpSpace } = await import('../src/chat/StorageSection')

const GB = 1024 ** 3
const items: StorageItem[] = [
  {
    id: 'worktree:done',
    category: 'worktree',
    label: 'Finished booking page',
    path: '/w/done',
    bytes: 3 * GB,
    taskId: 'done',
    thread: 'done',
    work: 'saved',
    removable: true,
    undo: 'on-remote',
  },
  {
    id: 'worktree:unpushed',
    category: 'worktree',
    label: 'Unpushed experiment',
    path: '/w/unpushed',
    bytes: 5 * GB,
    taskId: 'unpushed',
    thread: 'archived',
    work: 'unpushed',
    removable: true,
    undo: 'kept-in-git',
  },
  {
    id: 'trash',
    category: 'trash',
    label: 'Ramu’s trash',
    path: '/t',
    bytes: GB,
    removable: true,
    undo: 'none',
  },
]

/** Each row's label text and whether its checkbox starts checked. */
const rows = (html: string) =>
  [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => ({
    checked: /aria-checked="true"/.test(match[0]),
    text: match[0].replace(/<[^>]+>/g, ' '),
  }))

it('previews every removable item with what removal means, checking only safe ones', () => {
  const html = renderToStaticMarkup(
    createElement(FreeUpSpace, { hostId: 'h', items, onClose: () => {}, onFreed: () => {} }),
  )
  const shown = rows(html)
  const row = (label: string) => shown.find((entry) => entry.text.includes(label))!
  expect(row('Finished booking page').checked).toBe(true)
  expect(row('Unpushed experiment').checked).toBe(false)
  expect(row('Unpushed experiment').text).toContain('Not pushed')
  expect(row('Unpushed experiment').text).toContain('Its changes are kept in Git')
  expect(row('Ramu’s trash').checked).toBe(false)
  expect(row('Ramu’s trash').text).toContain('Can’t be undone')
  expect(html).toContain('Frees about 3.0 GB')
})
