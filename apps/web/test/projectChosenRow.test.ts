// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AUTO_PROJECT } from '@ramu/shared/types'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'

const state = vi.hoisted(() => ({
  tasks: [] as { id: string; reportsTo?: string }[],
  invoke: vi.fn(),
  select: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\d)\}/g, (_, key: string) => String(values[key])),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: state.invoke }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select: state.select }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: state.tasks, refresh: async () => {} }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: state.notify }))
vi.mock('../src/chat/TranscriptRow', () => ({
  TranscriptRow: ({ title, actions }: { title: string; actions: ReactNode }) =>
    createElement('div', null, title, actions),
}))
import { draftKey, draftStore, loadDraft, loadJsonDraft } from '../src/composer/drafts'
import { isAttachmentList } from '../src/composer/pendingAttachments'
import { loadRouteChoice, routeWhole } from '../src/composer/routeChoice'
import { ProjectChosenRow } from '../src/views/agent/components/ProjectChosenRow'

const repositories = [
  { id: 'r', name: 'ramu' },
  { id: 'a', name: 'account' },
]
let root: Root, box: HTMLElement
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.clearAllMocks()
  localStorage.clear()
  state.tasks = [{ id: 'project' }]
  box = document.createElement('div')
  root = createRoot(box)
})
afterEach(() => act(() => root.unmount()))
const show = (readOnly = false) =>
  act(async () =>
    root.render(
      createElement(ProjectChosenRow, { event: { kind: 'project-chosen', repositories }, taskId: 'project', readOnly }),
    ),
  )
const press = () => act(async () => box.querySelector('button')!.click())

it('brings the message, its files and what goes along unseen back to New thread, to choose one', async () => {
  const photo = { id: 'photo', name: 'crash.png', size: 5, mimeType: 'image/png', path: '' }
  const whole = withHiddenContext('Sign in from the menu', 'Issue #4: it drips.')
  state.invoke.mockResolvedValue({ text: whole, attachments: [photo] })
  await show()
  expect(box.textContent).toContain('This needs ramu and account, so it started as a project')
  await press()
  expect(state.invoke).toHaveBeenCalledWith('chats.useOne', 'project')
  const key = draftKey.newChat(AUTO_PROJECT)
  const store = draftStore('local')
  expect(loadDraft(key, store)).toBe('Sign in from the menu')
  expect(loadJsonDraft(`${key}:files`, 'local', isAttachmentList, [])).toEqual([photo])
  expect(loadRouteChoice(store, 'Sign in from the menu', ['r', 'a'])?.map((choice) => choice.projectId)).toEqual([
    'r',
    'a',
  ])
  expect(routeWhole(store, 'Sign in from the menu')).toBe(whole)
  expect(state.select).toHaveBeenCalledWith('local', { kind: 'new', projectId: AUTO_PROJECT })
})

it('stays a project once it has started a thread, or for someone who only watches', async () => {
  await show(true)
  expect(box.querySelector('button')).toBeNull()
  state.tasks = [{ id: 'project' }, { id: 't', reportsTo: 'project' }]
  await show()
  expect(box.querySelector('button')).toBeNull()
})

it('says why the project could not go and leaves New thread as it was', async () => {
  state.invoke.mockRejectedValue(new Error('This project already started a thread, so it stays.'))
  await show()
  await press()
  expect(state.notify).toHaveBeenCalled()
  expect(state.select).not.toHaveBeenCalled()
  expect(loadDraft(draftKey.newChat(AUTO_PROJECT), draftStore('local'))).toBe('')
})
