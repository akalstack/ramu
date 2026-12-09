import { createElement, isValidElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task, WorkspaceUiState } from '@ramu/shared/types'
import { ShowInLink } from '../src/navigation/NavHeader'
import { NO_ORIGIN, openThread } from '../src/navigation/openThread'

const state = vi.hoisted(() => ({
  buttons: [] as ComponentProps<'button'>[],
  ws: {
    ui: { sidebar: 'projects' } as Pick<WorkspaceUiState, 'sidebar'>,
    openTask: vi.fn(),
    setSidebar: vi.fn(),
  },
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (value: string) => value,
}))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => state.ws }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({ variant: _v, size: _s, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))

const thread = { id: 't1', title: 'Fix login' } as unknown as Task

beforeEach(() => {
  state.buttons = []
  vi.clearAllMocks()
})

/** The fake store, as the helper takes it: only the fields it reads are real. */
const store = () => state.ws as unknown as Parameters<typeof openThread>[0]

const text = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join('')
      : isValidElement(node)
        ? text((node.props as { children?: unknown }).children)
        : ''
const render = (sidebar: WorkspaceUiState['sidebar'], task: Task) => {
  state.ws.ui = { sidebar }
  return renderToStaticMarkup(createElement('div', null, createElement(ShowInLink, { task })))
}

it('links a thread opened from Needs you to its home, and keeps Needs you until it is followed', () => {
  expect(render('needs-you', thread)).toContain('Show in Threads')
  expect(render('projects', thread)).toBe('<div></div>')
  state.ws.ui = { sidebar: 'needs-you' }
  state.buttons.find((button) => text(button.children) === 'Show in Threads')!.onClick!({} as never)
  expect(state.ws.openTask).toHaveBeenCalledWith('t1')
  expect(state.ws.setSidebar).toHaveBeenCalledWith('projects')
})

it('keeps Needs you beside a thread opened from it, and opens the rest in Threads', () => {
  state.ws.ui = { sidebar: 'needs-you' }
  openThread(store(), 't1')
  expect(state.ws.setSidebar).toHaveBeenLastCalledWith('needs-you')

  // A notification or search result names no place, so Threads opens it, whatever was on screen.
  vi.clearAllMocks()
  openThread(store(), 't1', NO_ORIGIN)
  expect(state.ws.openTask).toHaveBeenCalledWith('t1')
  expect(state.ws.setSidebar).toHaveBeenCalledWith('projects')

  // Threads keeps a workspace tool that was open.
  vi.clearAllMocks()
  state.ws.ui = { sidebar: 'explorer' }
  openThread(store(), 't1')
  expect(state.ws.openTask).toHaveBeenCalledWith('t1')
  expect(state.ws.setSidebar).not.toHaveBeenCalled()
})
