import { expect, it } from 'vitest'
import { askedMessage, ramuMessage } from '@ramu/shared/chat/visibleMessage'
import { messageDecision, messageSource, type MessageSource, type ThreadRest } from '../src/agent/automatedDelivery'
import { reportBrief } from '../src/background/threads'

const resting: ThreadRest = { done: false, archived: false, paused: false, stopped: false, writing: false }
const automated: MessageSource[] = ['asked', 'peer', 'report', 'watch']

it('tells who a message comes from', () => {
  expect(messageSource(true, undefined, false)).toBe('person')
  // A routine or a chat app speaks for the person who set it up.
  expect(messageSource(true, { kind: 'thread-message', title: 'Other' }, false)).toBe('person')
  expect(messageSource(false, undefined, true)).toBe('person')
  expect(messageSource(false, askedMessage('Ramu is delivering this thread'), false)).toBe('asked')
  expect(messageSource(false, ramuMessage('Failing checks on {0}', { '0': 'url' }), false)).toBe('watch')
  expect(messageSource(false, { kind: 'thread-message', title: 'Other' }, false)).toBe('peer')
  expect(messageSource(false, { kind: 'thread-report', taskId: 't', title: 'T', outcome: 'completed' }, false)).toBe(
    'report',
  )
  // A message with no origin (a paired host, a terminal, a follow-up note) is another agent's.
  expect(messageSource(false, undefined, false)).toBe('peer')
})

it('delivers everything to a thread at rest or at work', () => {
  for (const source of automated) {
    expect(messageDecision(source, resting)).toBe('deliver')
    expect(messageDecision(source, { ...resting, writing: true })).toBe('deliver')
  }
})

it('always delivers what the person sends', () => {
  for (const rest of [
    { ...resting, done: true },
    { ...resting, archived: true },
    { ...resting, paused: true },
    { ...resting, stopped: true },
  ])
    expect(messageDecision('person', rest)).toBe('deliver')
})

it('holds every automated message for a done thread', () => {
  for (const source of automated) expect(messageDecision(source, { ...resting, done: true })).toBe('hold')
})

it('holds what Ramu noticed and what other agents sent for a stopped or paused thread', () => {
  for (const source of ['peer', 'report', 'watch'] as const) {
    expect(messageDecision(source, { ...resting, stopped: true })).toBe('hold')
    expect(messageDecision(source, { ...resting, paused: true })).toBe('hold')
    // A paused queue stays paused while a turn runs.
    expect(messageDecision(source, { ...resting, paused: true, writing: true })).toBe('hold')
  }
  // A stop is over once the person has the thread working again.
  expect(messageDecision('watch', { ...resting, stopped: true, writing: true })).toBe('deliver')
})

it('still delivers what was asked of a stopped or paused thread', () => {
  expect(messageDecision('asked', { ...resting, stopped: true })).toBe('deliver')
  expect(messageDecision('asked', { ...resting, paused: true })).toBe('deliver')
})

it('keeps nothing Ramu noticed about an archived thread, and holds the rest', () => {
  expect(messageDecision('watch', { ...resting, archived: true })).toBe('drop')
  expect(messageDecision('watch', { ...resting, archived: true, done: true })).toBe('drop')
  for (const source of ['asked', 'peer', 'report'] as const)
    expect(messageDecision(source, { ...resting, archived: true })).toBe('hold')
})

it('says a finished thread in one line for the digest', () => {
  expect(
    reportBrief(
      'Fix login',
      't1',
      {
        branch: 'ramu/fix-login',
        commit: 'abc1234def',
        pushed: false,
        delivery: 'local',
        checks: [{ command: 'pnpm test', verdict: 'passed' }],
      },
      undefined,
    ),
  ).toBe(
    '"Fix login" (threadId t1): finished · branch ramu/fix-login · commit abc1234 · checks passed · ready to deliver',
  )
  expect(reportBrief('Notes', 't2', { delivery: 'none' }, undefined)).toBe(
    '"Notes" (threadId t2): finished · nothing committed',
  )
  expect(
    reportBrief('Landed', 't3', { commit: 'fedcba987', landed: 'origin/main', delivery: 'landed' }, undefined),
  ).toBe('"Landed" (threadId t3): finished · commit fedcba9 on main · delivered')
  expect(
    reportBrief(
      'Broken',
      't4',
      {
        branch: 'b',
        commit: '1234567',
        pushed: true,
        delivery: 'pushed',
        checks: [{ command: 'x', verdict: 'failed' }],
      },
      undefined,
    ),
  ).toBe('"Broken" (threadId t4): finished · branch b · commit 1234567, pushed · checks failed · ready to deliver')
})
