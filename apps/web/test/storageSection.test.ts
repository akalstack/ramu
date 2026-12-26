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

const { FreeUpSpace } = await import('../src/chat/FreeUpSpace')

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

/** Each row's text and how its checkbox starts: "true", "false" or "mixed". */
const rows = (html: string) =>
  [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => ({
    checked: /aria-checked="(\w+)"/.exec(match[0])?.[1],
    text: match[0].replace(/<[^>]+>/g, ' '),
  }))

const draw = (shown: StorageItem[]) =>
  renderToStaticMarkup(createElement(FreeUpSpace, { hostId: 'h', items: shown, onClose: () => {}, onFreed: () => {} }))

it('previews every removable item, checking only safe ones', () => {
  const html = draw(items)
  const row = (label: string) => rows(html).find((entry) => entry.text.includes(label))!
  expect(row('Finished booking page').checked).toBe('true')
  expect(row('Unpushed experiment').checked).toBe('false')
  expect(row('Unpushed experiment').text).toContain('Not pushed')
  expect(row('Ramu’s trash').checked).toBe('false')
  expect(html).toContain('1 checked')
  expect(html).toContain('Remove 3.0 GB')
})

it('gives every group a checkbox with its name, its count and what a press leaves out', () => {
  const sections = [...draw(items).matchAll(/<section[\s\S]*?<\/section>/g)].map((match) => match[0])
  const heads = sections.map((section) => /<h5[\s\S]*?<\/h5>/.exec(section)![0])
  expect(heads.map((head) => /aria-label="([^"]+)"/.exec(head)?.[1])).toEqual([
    'Everything in Safe to remove',
    'Everything in Holds work that is not pushed',
    'Everything in Can’t be undone',
  ])
  expect(heads.map((head) => /aria-checked="(\w+)"/.exec(head)?.[1])).toEqual(['true', 'false', 'false'])
  expect(heads[1]).toContain('1 left out')
  // Nothing in it may be taken together, so its checkbox does nothing.
  expect(heads[1]).toMatch(/aria-disabled="true"/)
  expect(heads[2]).not.toMatch(/aria-disabled="true"/)
})

it('says once what working threads hold instead of listing it', () => {
  const html = draw([
    ...items,
    { ...items[0]!, id: 'worktree:busy', taskId: 'busy', label: 'Working on it', busy: true },
  ])
  expect(html).not.toContain('Working on it')
  expect(html.replace(/<[^>]+>/g, ' ')).toMatch(/In use by working threads\s+3\.0 GB/)
})
