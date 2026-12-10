import { expect, it } from 'vitest'
import type { AgentEvent } from '../src/types'
import { foldChatParts, type ChatBlock } from '../src/chat/chatFolding'
import { continuedParts, routineWake, wakeOnlyMessage } from '../src/chat/turnContinuations'

const block = (event: AgentEvent): ChatBlock => ({ kind: 'event', event })
const text = (value: string) => block({ kind: 'text', text: value })
const thinking = (value: string) => block({ kind: 'thinking', text: value })
const result = () => block({ kind: 'result', isError: false, text: '', costUsd: null })
const commandEnd = (command: string) =>
  block({ kind: 'background-command-end', commandId: command, command, failed: false })
const ramuWake = (failed = 0) =>
  block({
    kind: 'user',
    text: 'The background commands you said you would wait for have ended',
    from: {
      kind: 'ramu',
      title: failed ? 'Background commands ended: {0} failed' : 'Background commands ended',
      values: { 0: String(failed) },
      continues: true,
    },
  })
const steered = (value: string) => block({ kind: 'user', text: value, steered: true })
const report = block({ kind: 'user', text: 'Review found two issues', from: { kind: 'ramu', title: 'Review' } })

const split = (items: ChatBlock[], resumes: ChatBlock[]) =>
  continuedParts(items, {
    steer: (item) => item.kind === 'event' && item.event.kind === 'user' && !!item.event.steered,
    resume: (item) => resumes.includes(item),
    heads: (item) => item.kind === 'event' && item.event.kind === 'user' && !wakeOnlyMessage(item.event),
  })
const fold = (items: ChatBlock[], resumes: ChatBlock[]) =>
  foldChatParts(
    split(items, resumes).map((part) => part.items),
    new Map(),
    new Map(),
  )

it('keeps a turn, command finished, continuation, command finished, continuation as one piece of work', () => {
  const firstWake = thinking('The build finished')
  const secondWake = thinking('The tests finished')
  const items = [
    thinking('Starting the build'),
    text('Building; I will check the tests when it ends.'),
    result(),
    commandEnd('pnpm build'),
    firstWake,
    text('Build passed, waiting on the tests.'),
    result(),
    commandEnd('pnpm test'),
    secondWake,
    text('All green.'),
    result(),
  ]
  const parts = split(items, [firstWake, secondWake])
  expect(parts).toHaveLength(1)
  expect(parts[0]!.continuedFrom).toBe(items.indexOf(secondWake))
  const [shown] = fold(items, [firstWake, secondWake])
  // The command notices and the replies the wakes overtook are steps inside the one row; the latest reply stays out.
  expect(shown!.folded.filter((b) => b.kind === 'event' && b.event.kind === 'background-command-end')).toHaveLength(2)
  expect(shown!.folded).toContain(items[1])
  expect(shown!.folded).toContain(items[5])
  expect(shown!.answer).toEqual([items[9]])
})

it('lets a message the person steers in open its own part, and a later wake stays in that part', () => {
  const steer = steered('Also update the docs')
  const wake = thinking('The docs check finished')
  const items = [text('Running the checks.'), steer, text('Updating the docs.'), result(), wake, text('Docs done.')]
  const parts = split(items, [wake])
  expect(parts.map((part) => part.head)).toEqual([null, steer])
  expect(parts[1]!.items).toContain(wake)
  expect(parts[1]!.continuedFrom).toBe(2)
})

it('gives a report that carried the turn on a part of its own, so what it says stays in view', () => {
  const wake = ramuWake()
  const items = [text('Waiting on the review.'), result(), report, text('Fixing both.'), result(), wake, text('Fixed.')]
  const parts = split(items, [report, wake])
  expect(parts.map((part) => part.head)).toEqual([null, report])
  expect(parts[1]!.items).toContain(wake)
})

it('folds Ramu saying the commands passed, and keeps one that says some failed in view', () => {
  const passed = ramuWake()
  const failed = ramuWake(1)
  const [ok] = fold([text('Waiting.'), result(), passed, text('Passed.')], [passed])
  expect(ok!.folded).toContain(passed)
  const [bad] = fold([text('Waiting.'), result(), failed, text('One failed.')], [failed])
  expect(bad!.kept).toContain(failed)
  expect(routineWake({ kind: 'thread-message', title: 'Other thread' })).toBe(false)
})

it('keeps a question a continuation asks in view beside the one row', () => {
  const wake = thinking('The tests finished')
  const question = block({
    kind: 'permission-request',
    requestId: 'deploy',
    toolName: 'Bash',
    title: 'Deploy',
    input: 'pnpm deploy',
    options: [],
  } as unknown as AgentEvent)
  const items = [text('Waiting on the tests.'), result(), wake, text('Tests passed. Deploy now?'), question]
  const [shown] = fold(items, [wake])
  expect(shown!.answer).toEqual([items[3]])
  expect(shown!.after).toEqual([question])
  expect(shown!.folded).toContain(items[0])
})
