// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { PendingSubmission } from '../src/views/agent/lib/pendingSubmission'

vi.mock('../src/hostStorage', () => ({ storeForHost: () => localStorage }))
const { saveUnsentSubmissions, settleUnsent, trackSend, useUnsentMessages } =
  await import('../src/views/agent/lib/unsentSubmissions')

const item: PendingSubmission = {
  id: 'one',
  text: 'Hello',
  attachments: [],
  sentAt: 1,
  state: 'sending',
  taskId: 'task',
  payload: { outgoing: 'Hello', mode: 'queue', context: [], reviews: [] },
}

const row = () => renderHook(() => useUnsentMessages('task', 'host'))

it('counts a send from when it was sent, never as needing the person, until the host has it', async () => {
  const { result, rerender } = row()
  // Kept before it goes, and followed as underway only after that, as the message box sends.
  saveUnsentSubmissions(localStorage, 'session', [item])
  rerender()
  expect(result.current).toEqual({ count: 1, attention: false, since: 1 })
  await trackSend(
    'one',
    Promise.resolve().then(() => {
      settleUnsent(localStorage, 'session', 'one', { state: 'sent' })
      return { state: 'sent' as const }
    }),
  )
  rerender()
  expect(result.current).toBeNull()
})

it('does not call a message about to go cut off when the one before it arrives', () => {
  const { result, rerender } = row()
  saveUnsentSubmissions(localStorage, 'session', [item, { ...item, id: 'two', sentAt: 2 }])
  settleUnsent(localStorage, 'session', 'one', { state: 'sent' })
  rerender()
  expect(result.current).toEqual({ count: 1, attention: false, since: 2 })
})

it('asks for the person when a send failed, since it does not go again by itself', () => {
  const { result, rerender } = row()
  saveUnsentSubmissions(localStorage, 'session', [{ ...item, state: 'failed', error: 'No' }])
  rerender()
  expect(result.current).toEqual({ count: 1, attention: true, since: 1 })
})
