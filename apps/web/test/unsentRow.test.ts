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

it('never counts an ordinary send on its row, from the moment it is kept until the host has it', async () => {
  const seen: { waiting: number; failed: number }[] = []
  const { rerender } = renderHook(() => seen.push(useUnsentMessages('task', 'host')))
  // Kept before it goes, and followed as underway only after that, as the message box sends.
  saveUnsentSubmissions(localStorage, 'session', [item])
  rerender()
  await trackSend(
    'one',
    Promise.resolve().then(() => {
      settleUnsent(localStorage, 'session', 'one', { state: 'sent' })
      return { state: 'sent' as const }
    }),
  )
  rerender()
  expect(new Set(seen.map((counts) => JSON.stringify(counts)))).toEqual(new Set(['{"waiting":0,"failed":0}']))
})

it('counts one whose send failed at once', () => {
  const { result, rerender } = renderHook(() => useUnsentMessages('task', 'host'))
  saveUnsentSubmissions(localStorage, 'session', [{ ...item, state: 'failed', error: 'No' }])
  rerender()
  expect(result.current).toEqual({ waiting: 0, failed: 1 })
})
