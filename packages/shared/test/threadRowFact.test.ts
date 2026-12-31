import { translate } from '../src/i18n'
import type { ThreadStatus } from '../src/chat/threadStatus'
import { expect, it } from 'vitest'
import {
  stateIsPullRequest,
  chatRowHost,
  derivedBranch,
  showsHost,
  rowEmphasis,
  rowStateWords,
  rowTitleBright,
  showsStateWord,
  threadRowState,
  threadRowFact,
  threadRowPlace,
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
  // What the host recorded decides, whatever the prefix and after the title changed.
  expect(threadRowFact({ branch: 'feat/start', title: 'Choose the database', branchFromTitle: true })).toBeNull()
  expect(derivedBranch('ramu/start', 'Choose the database', false)).toBe(false)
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

it('a row’s icon says state only: unread never draws one, and a blocked or waiting goal is not Needs you', () => {
  const state = (
    status: { kind: ThreadStatus['kind'] } | null,
    extra: Partial<Parameters<typeof threadRowState>[0]> = {},
  ) => threadRowState({ status, done: false, ...extra })
  expect(state({ kind: 'finished' })).toBeNull()
  expect(state(null)).toBeNull()
  for (const kind of ['working', 'goal', 'checks'] as const) expect(state({ kind })).toBe('running')
  for (const kind of ['approval', 'input', 'turn-limit'] as const) expect(state({ kind })).toBe('needs-you')
  for (const kind of ['blocked', 'paused', 'stopped'] as const) expect(state({ kind })).toBeNull()
  expect(state({ kind: 'failed' })).toBe('failed')
  expect(state({ kind: 'waiting' })).toBe('held')
  expect(state(null, { waits: { tone: 'need' } })).toBe('needs-you')
  expect(state(null, { waits: { tone: 'quiet' } })).toBe('held')
  // Only a thread marked done shows the check mark, whatever else is true of it, as only it is listed under Done.
  for (const status of [
    null,
    ...(['working', 'failed', 'waiting', 'paused', 'finished'] as const).map((kind) => ({ kind })),
  ])
    expect(state(status, { done: true, waits: { tone: 'need' } })).toBe('done')
  expect(state(null, { pullRequest: { state: 'merged', stage: 'merged' } })).toBeNull()
})

it('an open pull request with checks running or failed takes the row’s icon, and a passing one leaves it empty', () => {
  const pr = (checks: string, stage = 'ready') => ({ state: 'open', stage, checks })
  expect(threadRowState({ status: null, done: false, pullRequest: pr('pending') })).toBe('checks-running')
  expect(threadRowState({ status: null, done: false, pullRequest: pr('failure') })).toBe('checks-failed')
  expect(threadRowState({ status: null, done: false, pullRequest: pr('success') })).toBeNull()
  expect(threadRowState({ status: null, done: false, pullRequest: { state: 'open', stage: 'checks-failing' } })).toBe(
    'checks-failed',
  )
  // Work in progress reads before the pull request.
  expect(threadRowState({ status: { kind: 'working' }, done: false, pullRequest: pr('failure') })).toBe('running')
  // Waiting only on PR checks defers to the pull request mark instead of showing a held clock.
  expect(
    threadRowState({
      status: { kind: 'waiting', short: 'Waiting for checks' },
      done: false,
      pullRequest: pr('pending'),
    }),
  ).toBe('checks-running')
})

it('rows tell work under way from work that ended', () => {
  for (const kind of ['working', 'goal', 'checks'] as const) expect(rowEmphasis({ kind })).toBe('ongoing')
  // Waiting is not done: a bright title, though never the colour of work.
  expect(rowEmphasis({ kind: 'waiting' })).toBe('held')
  // A usage limit is waited out, and a blocked goal asks nothing but is not over.
  expect(rowEmphasis({ kind: 'limit' })).toBe('held')
  expect(rowEmphasis({ kind: 'blocked' })).toBe('held')
  for (const kind of ['approval', 'input', 'turn-limit'] as const) expect(rowEmphasis({ kind })).toBe('needs-you')
  expect(rowEmphasis({ kind: 'failed' })).toBe('failed')
  for (const kind of ['finished', 'stopped', 'paused'] as const) expect(rowEmphasis({ kind })).toBe('quiet')
  expect(rowEmphasis(null)).toBe('quiet')
  // A chat whose threads work only waits itself; one of them needing the person or failing takes that colour.
  expect(rowEmphasis({ kind: 'waiting' }, { tone: 'quiet' })).toBe('held')
  expect(rowEmphasis({ kind: 'waiting' }, { tone: 'need' })).toBe('needs-you')
  expect(rowEmphasis({ kind: 'waiting' }, { tone: 'bad' })).toBe('failed')
  expect(rowTitleBright('ongoing')).toBe(true)
  expect(rowTitleBright('held')).toBe(true)
  expect(rowTitleBright('quiet')).toBe(false)
})

it('a row says what a thread waits for, and until when or for how long', () => {
  const NOW = 10 * 60_000
  const words = (status: Partial<ThreadStatus>, language: 'en' | 'id' = 'en') =>
    rowStateWords(
      { kind: 'waiting', short: '', full: '', ...status },
      (text, values) => translate(language, text, values),
      (at) => `T+${(at - NOW) / 60_000}`,
      NOW,
    )
  const limit = { kind: 'limit', short: 'Limit reached' } as const
  expect(words({ ...limit, until: NOW + 60_000 })).toBe('Limit reached · resumes T+1')
  expect(words({ ...limit, until: NOW + 60_000 }, 'id')).toBe('Batas tercapai · lanjut T+1')
  expect(words({ ...limit, until: NOW + 60_000, stops: true })).toBe('Limit reached · resets T+1')
  expect(words({ ...limit, until: NOW - 1 })).toBe('Limit reached')
  expect(words({ short: 'Waiting for memory', since: NOW - 3 * 60_000 })).toBe('Waiting for memory · 3m')
  expect(words({ short: 'Waiting for memory', since: NOW - 20_000 })).toBe('Waiting for memory')
  expect(words({ short: 'Waiting for space on {3}', values: { 3: 'A drive with a long name' } })).toBe(
    'Waiting for disk space',
  )
  expect(words({ kind: 'stopped', short: 'Stopped' })).toBe('Stopped')
})

it('names the host on every chat row, as This host only for the lone local one', () => {
  expect(chatRowHost({ name: 'mini', local: true, hostCount: 1 }, 'This host')).toBe('This host')
  expect(chatRowHost({ name: 'mini', local: true, hostCount: 2 }, 'This host')).toBe('mini')
  expect(chatRowHost({ name: 'nas', local: false, hostCount: 1 }, 'This host')).toBe('nas')
  expect(chatRowHost({ name: 'nas', hostCount: 3 }, 'This host')).toBe('nas')
  expect(chatRowHost({ name: ' ', local: true, hostCount: 1 }, 'This host')).toBeNull()
  expect(chatRowHost({ hostCount: 1 }, 'This host')).toBeNull()
})

it("draws one pull request mark: the state icon when checks run or fail, else the row's own", () => {
  const open = (checks: string) =>
    threadRowState({ status: null, pullRequest: { state: 'open', stage: 'x', checks }, done: false })
  expect(stateIsPullRequest(open('failure'))).toBe(true)
  expect(stateIsPullRequest(open('pending'))).toBe(true)
  expect(stateIsPullRequest(open('success'))).toBe(false)
  expect(stateIsPullRequest(null)).toBe(false)
})
