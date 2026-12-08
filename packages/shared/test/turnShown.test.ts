import { expect, it } from 'vitest'
import { turnShown } from '../src/chat/turnResult'

// Items named by what they are: a reply, a step that folds (tool, thinking), or something for the person (a card).
const is = {
  reply: (item: string) => item.startsWith('reply'),
  folds: (item: string) => item.startsWith('tool') || item.startsWith('thinking') || item.startsWith('reply'),
}

it('keeps the answer visible when a report card arrives after it, with the card after the answer', () => {
  expect(turnShown([['tool 1', 'reply', 'report card']], is)).toEqual([
    { work: ['tool 1'], answer: ['reply'], after: ['report card'] },
  ])
})

it('folds a tool that runs after the answer, and keeps the answer visible', () => {
  expect(turnShown([['tool 1', 'reply', 'thinking', 'tool 2', 'notice']], is)).toEqual([
    { work: ['tool 1', 'thinking', 'tool 2'], answer: ['reply'], after: ['notice'] },
  ])
})

it('leaves a report card with no reply in the open as work that does not fold', () => {
  expect(turnShown([['report card']], is)).toEqual([{ work: ['report card'], answer: [], after: [] }])
})

it('makes the last run of replies the answer, and folds the replies before it', () => {
  expect(turnShown([['reply 1', 'tool 1', 'reply 2', 'reply 3', 'approval']], is)).toEqual([
    { work: ['reply 1', 'tool 1'], answer: ['reply 2', 'reply 3'], after: ['approval'] },
  ])
})

it('keeps the answer in its part when a later part brings only a report card', () => {
  expect(turnShown([['tool 1', 'reply'], ['tool 2']], is)).toEqual([
    { work: ['tool 1'], answer: ['reply'], after: [] },
    { work: ['tool 2'], answer: [], after: [] },
  ])
})

it('folds the replies of a part a later reply overtook', () => {
  expect(turnShown([['reply 1', 'card'], ['reply 2']], is)).toEqual([
    { work: ['reply 1', 'card'], answer: [], after: [] },
    { work: [], answer: ['reply 2'], after: [] },
  ])
})
