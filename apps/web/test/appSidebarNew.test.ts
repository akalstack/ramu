// @vitest-environment jsdom
import { createElement, type ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppSidebar } from '../src/navigation/AppSidebar'
import { configureLanguage } from '../src/i18n'

vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys, NEW_CHAT_KEYS: 'mod+shift+n' }))

beforeEach(() => {
  // The scroll area asks for these, and jsdom has none.
  Element.prototype.getAnimations = () => []
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  configureLanguage('en')
  vi.unstubAllGlobals()
})

const thread = 'New thread (mod+n)'

function open(own: Partial<ComponentProps<typeof AppSidebar>> = {}) {
  const onNewThread = vi.fn()
  const onNewChat = vi.fn()
  render(
    createElement(AppSidebar, {
      current: 'threads',
      starting: false,
      counts: { needsYou: 0, pullRequests: 0 },
      pullRequestsText: '',
      onPlace() {},
      onNewThread,
      onNewChat,
      onSearch() {},
      threads: null,
      footer: null,
      ...own,
    }),
  )
  return { onNewThread, onNewChat }
}

const button = () => screen.getByRole('button', { name: thread })
const row = () => screen.getByRole('button', { name: 'New project' })

it('opens New thread from the button at the end of the New project row, and New project from the row', async () => {
  const { onNewThread, onNewChat } = open()
  fireEvent.click(button())
  expect(onNewThread).toHaveBeenCalledOnce()
  // The row opens a frame after its press, so wait for its own before saying the button opened no chat.
  fireEvent.click(row())
  await waitFor(() => expect(onNewChat).toHaveBeenCalled())
  expect(onNewChat).toHaveBeenCalledOnce()
  expect(onNewThread).toHaveBeenCalledOnce()
})

it('keeps the two apart: siblings, the row first, each with its own tooltip', () => {
  open()
  expect(row().contains(button())).toBe(false)
  expect(row().compareDocumentPosition(button()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(row().title).toBe('New project (mod+shift+n)')
  expect(button().title).toBe(thread)
})

it('marks only the one whose page is on screen', () => {
  open({ starting: 'chat' })
  expect(row().getAttribute('aria-current')).toBe('true')
  expect(button().getAttribute('aria-current')).toBeNull()
  cleanup()
  open({ starting: 'thread' })
  expect(row().getAttribute('aria-current')).toBeNull()
  expect(button().getAttribute('aria-current')).toBe('true')
})

it('has no second button while chats are off: the row is New thread', async () => {
  const { onNewThread } = open({ onNewChat: undefined, starting: 'thread' })
  const only = screen.getAllByRole('button', { name: /New thread/ })
  expect(only).toHaveLength(1)
  expect(only[0]!.getAttribute('aria-current')).toBe('true')
  fireEvent.click(only[0]!)
  await waitFor(() => expect(onNewThread).toHaveBeenCalledOnce())
})

it('is named in Indonesian', () => {
  configureLanguage('id')
  open()
  expect(screen.getByRole('button', { name: 'Thread baru (mod+n)' })).toBeTruthy()
})
