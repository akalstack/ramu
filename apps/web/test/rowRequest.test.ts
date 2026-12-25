import { describe, expect, it, vi } from 'vitest'
import type { Task, ThreadInputRequest } from '@ramu/shared/types'

vi.mock('../src/i18n', () => ({ t: (text: string) => text }))

const { rowRequest, rowRequestText } = await import('../src/sidebar/projects/rowRequest')

const approval: ThreadInputRequest = { sessionId: 's1', requestId: 'r1', kind: 'approval', title: 'Run pnpm test' }
const question: ThreadInputRequest = { sessionId: 's2', requestId: 'r2', kind: 'question', title: 'Which database?' }
const task = (requests: ThreadInputRequest[], extra: Partial<Task> = {}) =>
  ({
    status: 'active',
    inputSummary: { count: requests.length, approvals: 0, connectors: 0, requests },
    ...extra,
  }) as Task

describe('the request a thread’s row names', () => {
  it('names the first request, and none once the thread is done or archived', () => {
    expect(rowRequest(task([approval, question]))).toBe(approval)
    expect(rowRequest(task([]))).toBeNull()
    expect(rowRequest(task([approval], { doneAt: 1 }))).toBeNull()
    expect(rowRequest(task([approval], { status: 'archived' }))).toBeNull()
  })

  it('says what kind of request it is when the request has no words', () => {
    expect(rowRequestText(approval)).toBe('Run pnpm test')
    expect(rowRequestText({ ...approval, title: '' })).toBe('Approval')
    expect(rowRequestText({ ...question, title: '' })).toBe('Question')
  })
})
