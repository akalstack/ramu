// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'

vi.hoisted(() => {
  ;(globalThis as { ramu?: unknown }).ramu = { on: () => () => {}, invoke: async () => null }
})

import { ShowMore } from '../src/components/show-more'
import { ThreadTitleMenu } from '../src/workspace/ThreadTitle'

afterEach(cleanup)

it('is a chevron without words that says aloud and in its tooltip what it does', () => {
  const toggle = vi.fn()
  const { rerender } = render(createElement(ShowMore, { open: false, onToggle: toggle }))
  const closed = screen.getByRole('button', { name: 'Show more', expanded: false })
  expect(closed.textContent).toBe('')
  expect(closed.title).toBe('Show more')
  fireEvent.click(closed)
  expect(toggle).toHaveBeenCalledOnce()
  rerender(createElement(ShowMore, { open: true, onToggle: toggle }))
  expect(screen.getByRole('button', { name: 'Show less', expanded: true }).querySelector('.rotate-180')).toBeTruthy()
})

it('marks an open title as a project or a thread, for the eye and for a screen reader', () => {
  const title = (task: Partial<Task>) =>
    render(createElement(ThreadTitleMenu, { task: { title: 'Release', ...task } as Task, menu: () => [] })).container
  expect(
    title({ projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, inApp: true } } as Partial<Task>).querySelector(
      '[data-kind-mark="project"] svg',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Project, Release' })).toBeTruthy()
  cleanup()
  expect(title({}).querySelector('[data-kind-mark="thread"] svg')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Thread, Release' })).toBeTruthy()
})
