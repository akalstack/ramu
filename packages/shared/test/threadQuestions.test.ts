import { expect, it } from 'vitest'
import { foldThreadQuestions, threadQuestionEnd } from '../src/chat/threadQuestions'
import type { AgentEvent } from '../src/types/agent'

const asked = (open: boolean, outcome?: string): AgentEvent => ({
  kind: 'thread-question',
  taskId: 't1',
  title: 'Fix login',
  sessionId: 's1',
  request: {
    requestId: 'q1',
    questions: [{ question: 'Which provider?', header: 'Provider', multiSelect: false, options: [] }],
  },
  open,
  ...(outcome ? { outcome } : {}),
})

it('shows a started thread’s question once, where it was first shown, in its newest state', () => {
  const first = asked(true)
  const closed = asked(false, 'answered')
  const other: AgentEvent = { ...(asked(true) as Extract<AgentEvent, { kind: 'thread-question' }>), sessionId: 's2' }
  const folded = foldThreadQuestions([first, { kind: 'text', text: 'meanwhile' } as AgentEvent, closed, other])
  expect(folded.get(first)).toMatchObject({ open: false, outcome: 'answered' })
  expect(folded.get(closed)).toBeNull()
  expect(folded.get(other)).toMatchObject({ open: true, sessionId: 's2' })
  // The events themselves are left as they were read.
  expect(first).toMatchObject({ open: true })
})

it('says how a shown question ended', () => {
  expect(threadQuestionEnd('answered')).toBe('Answered')
  expect(threadQuestionEnd('obsolete')).toBe('No longer needed')
  expect(threadQuestionEnd(undefined)).toBe('No longer waiting')
})
