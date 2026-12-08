import { expect, it } from 'vitest'
import { foldChatTurn, type ChatBlock, type ToolUse, type ToolResult } from '../src/chat/chatFolding'
import type { AgentEvent } from '../src/types'
const tool = (id: string): ToolUse => ({ kind: 'tool-use', toolUseId: id, name: 'Bash', summary: id })
const result = (id: string, isError = false): ToolResult => ({
  kind: 'tool-result',
  toolUseId: id,
  summary: id,
  isError,
})
const answer: ChatBlock = { kind: 'event', event: { kind: 'text', text: 'Final answer' } }
const event = (event: AgentEvent): ChatBlock => ({ kind: 'event', event })
it('keeps failures visible while retaining successful calls and their final answer', () => {
  const calls = [tool('success'), tool('failure'), tool('missing')]
  const results = new Map([
    ['success', result('success')],
    ['failure', result('failure', true)],
  ])
  const folded = foldChatTurn([{ kind: 'tools', tools: calls }, answer], new Map(), results)
  expect(folded.folded).toEqual([{ kind: 'tools', tools: [calls[0]] }])
  expect(folded.kept).toEqual([{ kind: 'tools', tools: [calls[1], calls[2]] }])
  expect(folded.answer).toEqual([answer])
  expect(results.get('failure')?.summary).toBe('failure')
})
it('keeps unfinished background tools out of completed work', () => {
  const call = tool('background')
  expect(
    foldChatTurn(
      [{ kind: 'tools', tools: [call] }, answer],
      new Map(),
      new Map([['background', { ...result('background'), running: true }]]),
    ).kept,
  ).toHaveLength(1)
})
it('retains pending or declined permissions, and folds approved ones', () => {
  const permission = (id: string) =>
    event({ kind: 'permission-request', requestId: id, toolName: 'Bash', title: id, detail: '' })
  const pending = permission('pending'),
    denied = permission('denied'),
    allowed = permission('allowed'),
    allowedUser = permission('allowed-user'),
    allowedAuto = permission('allowed-auto')
  const folded = foldChatTurn(
    [pending, denied, allowed, allowedUser, allowedAuto, answer],
    new Map([
      ['denied', 'denied'],
      ['allowed', 'allowed'],
      ['allowed-user', 'allowed-user'],
      ['allowed-auto', 'allowed-auto'],
    ]),
    new Map(),
  )
  expect(folded.kept).toEqual([pending, denied])
  expect(folded.folded).toEqual([allowed, allowedUser, allowedAuto])
})
const commandEnd = (failed: boolean): ChatBlock =>
  event({ kind: 'background-command-end', commandId: 'c', command: 'pnpm test', failed })
it('keeps the answer open when a background command ends after it', () => {
  const work: ChatBlock = { kind: 'tools', tools: [tool('a')] }
  const folded = foldChatTurn([work, answer, commandEnd(false)], new Map(), new Map([['a', result('a')]]))
  expect(folded.folded).toEqual([work, commandEnd(false)])
  expect(folded.answer).toEqual([answer])
  const failed = foldChatTurn([work, answer, commandEnd(true)], new Map(), new Map([['a', result('a')]]))
  expect(failed.answer).toEqual([answer])
  expect(failed.after).toEqual([commandEnd(true)])
})
it('folds a background command that ended well with the work around it, and keeps a failed one in view', () => {
  const folded = foldChatTurn([commandEnd(false), commandEnd(true), answer], new Map(), new Map())
  expect(folded.folded).toEqual([commandEnd(false)])
  expect(folded.kept).toEqual([commandEnd(true)])
})
it('keeps tool-suggestion cards in view outside the folded work', () => {
  const suggestion = event({ kind: 'tool-suggestion', cardId: 'card-1' })
  const work: ChatBlock = { kind: 'tools', tools: [tool('a')] }
  const folded = foldChatTurn([work, suggestion, answer], new Map(), new Map([['a', result('a')]]))
  expect(folded.folded).toEqual([work])
  expect(folded.kept).toEqual([suggestion])
  expect(folded.answer).toEqual([answer])
})
it('keeps the reply out of the work when something follows the turn’s result, such as a goal picked up again', () => {
  const call = tool('step')
  const done = event({ kind: 'result', isError: false, text: 'Final answer', costUsd: null })
  const goal = event({
    kind: 'goal',
    goal: { id: 'g', objective: 'Ship it', status: 'active', turns: 1, reason: '', updatedAt: 1 },
  } as AgentEvent)
  const folded = foldChatTurn(
    [{ kind: 'tools', tools: [call] }, answer, done, goal],
    new Map(),
    new Map([['step', result('step')]]),
  )
  expect(folded.folded).toEqual([{ kind: 'tools', tools: [call] }])
  expect(folded.answer).toEqual([answer])
  expect(folded.after).toEqual([done, goal])
})

it('keeps the answer visible above a report card and an idle compaction that arrive after it', () => {
  const step: ChatBlock = { kind: 'tools', tools: [tool('a')] }
  const report = event({
    kind: 'user',
    text: 'Polish: needs you',
    from: { kind: 'thread-report', taskId: 't', title: 'Polish', outcome: 'needs-input' },
  } as AgentEvent)
  const compaction = event({ kind: 'compaction', state: 'completed' })
  const later: ChatBlock = { kind: 'tools', tools: [tool('b')] }
  const folded = foldChatTurn(
    [step, answer, report, later, compaction],
    new Map(),
    new Map([
      ['a', result('a')],
      ['b', result('b')],
    ]),
  )
  expect(folded.folded).toEqual([step, later])
  expect(folded.answer).toEqual([answer])
  expect(folded.after).toEqual([report, compaction])
})
