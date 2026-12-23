// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Attachment, QueuedMessage } from '@ramu/shared/types'
import { useQueuedEdit } from '../src/views/agent/hooks/useQueuedEdit'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke }) }))
vi.mock('../src/views/agent/lib/messages', async () => ({
  visibleText: (await import('@ramu/shared/chat/visibleMessage')).visibleMessage,
}))

const CONTEXT = '\n\n<ramu-context>\nopen files\n</ramu-context>'
const steer: QueuedMessage = { id: 'm', text: `old words${CONTEXT}`, mode: 'steer' }
const file = (id: string): Attachment => ({ id, name: `${id}.txt`, mimeType: 'text/plain', size: 1, path: '' })

function open(first: QueuedMessage[] = [steer]) {
  let text = 'half typed'
  const notices: string[] = []
  const errors: string[] = []
  const hook = renderHook(
    ({ queued }) => {
      const [attachments, setAttachments] = useState<Attachment[]>([])
      const edit = useQueuedEdit({
        sessionId: 's',
        queued,
        draft: () => text,
        setDraft: (next) => (text = next),
        attachments,
        setAttachments,
        act: async (run) => {
          await run().catch((error: Error) => errors.push(error.message))
        },
        notify: (notice) => notices.push(notice),
        focus() {},
      })
      return { ...edit, attachments, setAttachments }
    },
    { initialProps: { queued: first } },
  )
  act(() => hook.result.current.start(first[0]!, 'steer'))
  return {
    hook,
    notices,
    errors,
    text: () => text,
    type: (next: string) => (text = next),
    queue: (queued: QueuedMessage[]) => hook.rerender({ queued }),
    save: () => act(async () => void hook.result.current.save()),
  }
}

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

it('holds a steer, saves over it with its hidden context, and gives back what was being typed', async () => {
  const box = open()
  expect(box.text()).toBe('old words')
  expect(invoke.mock.calls).toEqual([['agent.holdQueued', 's', 'm', true]])
  box.queue([{ ...steer, held: true }])
  box.type('new words')
  await box.save()
  expect(invoke.mock.calls.slice(1)).toEqual([['agent.editQueued', 's', 'm', `new words${CONTEXT}`]])
  expect(box.text()).toBe('half typed')
  expect(box.hook.result.current.edit).toBeNull()
})

it('releases a cancelled edit unchanged', () => {
  const box = open()
  box.type('never mind')
  act(() => box.hook.result.current.cancel())
  expect(invoke.mock.lastCall).toEqual(['agent.holdQueued', 's', 'm', false])
  expect(box.text()).toBe('half typed')
})

it('says so when the agent took the message first, and keeps the changes', () => {
  const untouched = open()
  untouched.queue([])
  expect(untouched.text()).toBe('half typed')
  expect(untouched.notices).toEqual(['That message was already sent or removed, so it can no longer be edited.'])
  const changed = open()
  changed.type('new words')
  act(() => changed.hook.result.current.setAttachments([file('a')]))
  changed.queue([])
  expect(changed.text()).toBe('new words\n\nhalf typed')
  expect(changed.hook.result.current.attachments.map((entry) => entry.id)).toEqual(['a'])
  expect(changed.notices[0]).toContain('Your changes are in the message box')
})

it('opens a refused save again, then keeps its words once the message is seen to be gone', async () => {
  const box = open()
  box.queue([{ ...steer, held: true }])
  box.type('new words')
  invoke.mockRejectedValue(new Error('refused'))
  await box.save()
  expect(box.errors).toEqual(['refused'])
  expect(box.hook.result.current.edit).toEqual({ id: 'm', kind: 'steer' })
  expect(box.text()).toBe('new words')
  box.queue([])
  expect(box.text()).toBe('new words\n\nhalf typed')
})

it('does not save over what another device saved', () => {
  const box = open([{ ...steer, held: true }])
  // Already held elsewhere, so it opens without a second hold.
  expect(invoke).not.toHaveBeenCalled()
  box.type('mine')
  box.queue([{ ...steer, text: `theirs${CONTEXT}` }])
  expect(box.hook.result.current.edit).toBeNull()
  expect(box.text()).toBe('mine\n\nhalf typed')
  expect(box.notices[0]).toContain('changed on another device')
  expect(invoke).not.toHaveBeenCalled()
})

it('holds a message released elsewhere again before saving over it', async () => {
  const box = open([{ ...steer, held: true }])
  box.queue([steer])
  box.type('mine')
  await box.save()
  expect(invoke.mock.calls.map(([method]) => method)).toEqual(['agent.holdQueued', 'agent.editQueued'])
})

it('releases the message when the thread is left mid-edit, and drops the edit of one the person removes', () => {
  const box = open()
  act(() => box.hook.result.current.drop('m'))
  box.queue([])
  expect(box.notices).toEqual([])
  expect(box.text()).toBe('half typed')
  const left = open()
  left.hook.unmount()
  expect(invoke.mock.lastCall).toEqual(['agent.holdQueued', 's', 'm', false])
})
