// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import { ProjectContextRow } from '../src/views/agent/components/ProjectContextRow'

const host = vi.hoisted(() => ({ context: [] as unknown[], invoke: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values?: Record<string, unknown>) => text.replace('{0}', String(values?.[0] ?? '')),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => host }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/chat/TranscriptRow', () => ({
  TranscriptRow: ({ title, actions }: { title: string; actions: ReactNode }) =>
    createElement('div', null, title, actions),
}))

let root: Root, box: HTMLElement
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  box = document.createElement('div')
  root = createRoot(box)
  host.invoke = vi.fn(async (method: string, _task: string, items?: ChatContextItem[]) => {
    if (method === 'chats.setContext') host.context = items!
    return host.context
  })
})
afterEach(() => act(() => root.unmount()))

const show = (suggested: boolean, readOnly = false) =>
  act(async () =>
    root.render(
      createElement(ProjectContextRow, {
        event: {
          kind: 'project-context',
          repositories: [{ id: 'web', name: 'web' }],
          ...(suggested ? { suggested: true as const } : {}),
        },
        taskId: 'project',
        readOnly,
      }),
    ),
  )
const press = () => act(async () => box.querySelector('button')!.click())
const api = { kind: 'repository', id: 'api' }
const web = { kind: 'repository', id: 'web' }

it('says what joined Context, and Undo takes only that out', async () => {
  host.context = [api, web]
  await show(false)
  expect(box.textContent).toBe('Added web to this project’s ContextUndo')
  await press()
  expect(host.context).toEqual([api])
  expect(box.querySelector('button')).toBeNull()
})

it('offers repositories once chosen by the person, and nothing to someone who only watches', async () => {
  host.context = [api]
  await show(true)
  expect(box.querySelector('button')!.textContent).toBe('Add to Context')
  await press()
  expect(host.context).toEqual([api, web])
  expect(box.querySelector('button')).toBeNull()
  host.context = [api]
  await show(true, true)
  expect(box.querySelector('button')).toBeNull()
})
