import { expect, it } from 'vitest'
import { answerMessage, answerPairs, askedQuestion, parseAnswerMessage, questionPreview } from '../src/chat/questions'
import { inputSummary } from '../src/chat/inputSummary'
import type { AgentQuestion } from '../src/types'

const text = 'Ship **this** layout?\n\n![Work before and after](/shots/pair.png)\n\n- keeps `<id>` and `__init__`'
const question: AgentQuestion = { header: '', question: text, multiSelect: false, options: [] }

it('reads a Markdown question as one plain line, keeping what code spans say', () => {
  expect(questionPreview(text)).toBe('Ship this layout? keeps <id> and __init__')
  expect(questionPreview('![Before and after](/shots/pair.png)')).toBe('Before and after')
})

it('lists a waiting question without its Markdown', () => {
  const summary = inputSummary([{ kind: 'question', requestId: 'r', questions: [question] }], 's')
  expect(summary?.requests[0]?.title).toBe('Ship this layout? keeps <id> and __init__')
})

it('pairs a late answer with a question of several paragraphs', () => {
  const sent = parseAnswerMessage(answerMessage('r1', [{ question: text, answer: 'Yes' }]))!
  const [pair, ...rest] = answerPairs(sent.body)
  expect(rest).toEqual([])
  expect(pair?.question).not.toContain(' - ')
  expect(pair?.answer).toBe('Yes')
  expect(askedQuestion([question], pair!.question)).toBe(question)
})
