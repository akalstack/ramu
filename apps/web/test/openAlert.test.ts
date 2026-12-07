import { expect, it, vi } from 'vitest'
import { openAlert } from '../src/chat/openAlert'

it("brings the alert's host on screen with its conversation, and clears its notice there", () => {
  const select = vi.fn()
  const dismiss = vi.fn()
  openAlert({ host: 'studio', taskId: 'main', sessionId: 's1' }, { select, dismiss })
  expect(select).toHaveBeenCalledWith('studio', { kind: 'alert', taskId: 'main', sessionId: 's1' })
  expect(dismiss).toHaveBeenCalledWith('studio', 'agent:s1')
})

it("scrolls to a helper's question while clearing the thread's own notice", () => {
  const select = vi.fn()
  const dismiss = vi.fn()
  openAlert(
    { host: 'local', taskId: 't', sessionId: 'helper', requestId: 'r1', noticeId: 'agent:parent' },
    { select, dismiss },
  )
  expect(select).toHaveBeenCalledWith('local', { kind: 'alert', taskId: 't', sessionId: 'helper', requestId: 'r1' })
  expect(dismiss).toHaveBeenCalledWith('local', 'agent:parent')
})

it('leaves out a request with no session to find it in, and dismisses nothing it cannot name', () => {
  const select = vi.fn()
  const dismiss = vi.fn()
  openAlert({ host: 'local', taskId: 't', requestId: 'r1' }, { select, dismiss })
  expect(select).toHaveBeenCalledWith('local', { kind: 'alert', taskId: 't' })
  expect(dismiss).not.toHaveBeenCalled()
})
