import { expect, it } from 'vitest'
import {
  deliveryRowWord,
  derivedBranch,
  showsHost,
  rowEmphasis,
  rowStateWord,
  rowTitleBright,
  showsDoneCheck,
  showsStateWord,
  showsStatusMark,
  threadRowFact,
  threadRowPlace,
  threadRowStatus,
} from '../src/chat/threadRowFact'

const pr = { number: 231 }

it('shows the pull request first, then the branch, then nothing', () => {
  expect(threadRowFact({ pullRequest: pr, branch: 'feat/x' })).toEqual({ kind: 'pull-request', pullRequest: pr })
  expect(threadRowFact({ pullRequest: null, branch: 'feat/x' })).toEqual({ kind: 'branch', branch: 'feat/x' })
  expect(threadRowFact({ branch: '  ' })).toBeNull()
  expect(threadRowFact({})).toBeNull()
})

it('gives a row a state word only while there is something to say', () => {
  for (const kind of ['working', 'approval', 'input', 'failed', 'waiting', 'limit'])
    expect(showsStateWord({ kind })).toBe(true)
  // Finished shows its check and time alone; an idle thread shows its time alone.
  expect(showsStateWord({ kind: 'finished' })).toBe(false)
  expect(showsStateWord(null)).toBe(false)
  expect(showsStateWord(undefined)).toBe(false)
})

it('leaves out the branch Ramu named after the thread, and shows one the person chose or main', () => {
  expect(threadRowFact({ branch: 'ramu/fix-login-redirect', title: 'Fix login redirect' })).toBeNull()
  // Renamed since: still Ramu's own shape.
  expect(threadRowFact({ branch: 'ramu/start', title: 'Choose the database' })).toBeNull()
  expect(threadRowFact({ branch: 'ramu/fix-login-redirect-2', title: 'Fix login redirect' })).toBeNull()
  // A prefix of the person's own still names the branch after the title.
  expect(threadRowFact({ branch: 'ahmad/fix-login-redirect', title: 'Fix login redirect' })).toBeNull()
  expect(threadRowFact({ branch: 'main', title: 'Fix login redirect' })).toEqual({ kind: 'branch', branch: 'main' })
  expect(threadRowFact({ branch: 'feat/payments-v2', title: 'Fix login redirect' })).toEqual({
    kind: 'branch',
    branch: 'feat/payments-v2',
  })
  expect(threadRowFact({ branch: 'ramu/Custom_Name', title: 'Fix login redirect' })).toEqual({
    kind: 'branch',
    branch: 'ramu/Custom_Name',
  })
  expect(derivedBranch('fix-login-redirect', 'Fix login redirect')).toBe(false)
})

it('picks exactly one status word: asking the person, then delivery, then the state, then the pull request', () => {
  const landing = { position: 1, state: 'landing' as const, step: 'ci' as const }
  expect(threadRowStatus({ state: { asks: false }, delivery: landing, pullRequest: true })).toBe('delivery')
  expect(threadRowStatus({ state: { asks: true }, delivery: landing })).toBe('state')
  expect(threadRowStatus({ state: { asks: false }, pullRequest: true })).toBe('state')
  expect(threadRowStatus({ pullRequest: true })).toBe('pull-request')
  expect(threadRowStatus({})).toBeNull()
  expect(deliveryRowWord(landing)).toMatchObject({ text: 'Delivering', full: 'Delivering · waiting for CI' })
  expect(deliveryRowWord({ position: 2, state: 'queued' })).toMatchObject({
    text: 'In line to deliver · {2}',
    values: { 2: { ordinal: 2 } },
  })
})

it('names the host on rows only when there is more than one', () => {
  expect(showsHost(0)).toBe(false)
  expect(showsHost(1)).toBe(false)
  expect(showsHost(2)).toBe(true)
})

it('names a row’s project, or its chat app outside any project, and neither on a conversation under Chats', () => {
  expect(threadRowPlace({ project: 'ramu', channel: 'Telegram' })).toBe('ramu')
  expect(threadRowPlace({ channel: 'Telegram' })).toBe('Telegram')
  expect(threadRowPlace({ channel: 'Chat' })).toBe('Chat')
  expect(threadRowPlace({ channel: 'Telegram', inChats: true })).toBeUndefined()
  expect(threadRowPlace({ channel: 'Chat', inChats: true })).toBeUndefined()
  expect(threadRowPlace({})).toBeUndefined()
})

it('a row never draws a check beside its unread dot', () => {
  // Finished and not viewed: the unread dot says it, so no glyph.
  expect(showsStatusMark({ kind: 'finished' })).toBe(false)
  expect(showsStatusMark(null)).toBe(false)
  for (const kind of [
    'working',
    'goal',
    'verifying',
    'approval',
    'input',
    'limit',
    'failed',
    'stopped',
    'waiting',
    'checks',
  ])
    expect(showsStatusMark({ kind })).toBe(true)
  // Marked done: the check shows only with nothing unread and no live status.
  expect(showsDoneCheck(null, true, false)).toBe(true)
  expect(showsDoneCheck(null, true, true)).toBe(false)
  expect(showsDoneCheck({ kind: 'finished' }, true, true)).toBe(false)
  expect(showsDoneCheck({ kind: 'working' }, true, false)).toBe(false)
  expect(showsDoneCheck(null, false, false)).toBe(false)
})

it('rows tell work under way from work that ended', () => {
  for (const kind of ['working', 'goal', 'verifying', 'checks']) expect(rowEmphasis({ kind })).toBe('ongoing')
  // Waiting its turn is not done: the softer running colour, never the grey of a finished row.
  expect(rowEmphasis({ kind: 'waiting' })).toBe('held')
  for (const kind of ['approval', 'input', 'blocked', 'turn-limit', 'limit'])
    expect(rowEmphasis({ kind })).toBe('needs-you')
  expect(rowEmphasis({ kind: 'failed' })).toBe('failed')
  for (const kind of ['finished', 'stopped', 'paused']) expect(rowEmphasis({ kind })).toBe('quiet')
  expect(rowEmphasis(null)).toBe('quiet')
  // A chat whose threads work is ongoing; one of them needing the person or failing takes that colour.
  expect(rowEmphasis({ kind: 'waiting' }, { tone: 'quiet' })).toBe('ongoing')
  expect(rowEmphasis({ kind: 'waiting' }, { tone: 'need' })).toBe('needs-you')
  expect(rowEmphasis({ kind: 'waiting' }, { tone: 'bad' })).toBe('failed')
  expect(rowTitleBright('ongoing')).toBe(true)
  expect(rowTitleBright('held')).toBe(true)
  expect(rowTitleBright('quiet')).toBe(false)
})

it('a wait for room is said in short on a row', () => {
  expect(rowStateWord({ short: 'Waiting for room · {2}' })).toBe('Waiting · {2}')
  expect(rowStateWord({ short: 'Waiting for room' })).toBe('Waiting')
  expect(rowStateWord({ short: 'Paused · host busy' })).toBe('Paused · host busy')
  expect(rowStateWord({ short: 'Stopped' })).toBe('Stopped')
})
