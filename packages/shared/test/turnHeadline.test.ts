import { describe, expect, it } from 'vitest'
import { formatDuration, isTurnThinking } from '../src/chat/agentActivity'
import {
  toolCountsLine,
  outcomeHeadline,
  pausedHeadline,
  saysCall,
  statusLine,
  turnOutcome,
  workingHeadline,
} from '../src/chat/turnHeadline'
import { translate } from '../src/i18n'

const say = (text: string, values?: Record<string, string>) => translate('en', text, values)
const id = (text: string, values?: Record<string, string>) => translate('id', text, values)
describe('workingHeadline', () => {
  it('counts a running turn as Working for, whatever it is doing', () => {
    expect(workingHeadline(say, { elapsed: '14m 37s' })).toBe('Working for 14m 37s')
    expect(workingHeadline(say, { elapsed: '3s', thinking: true })).toBe('Working for 3s')
    expect(workingHeadline(say, { elapsed: '45s', waitingOn: [{ name: 'pnpm test', isCommand: true }] })).toBe(
      'Working for 45s',
    )
    expect(workingHeadline(say, { elapsed: '3s', goal: true })).toBe('Working on goal for 3s')
  })

  it('names the phase while nothing counts', () => {
    expect(workingHeadline(say)).toBe('Working')
    expect(workingHeadline(say, { starting: true })).toBe('Starting…')
    expect(workingHeadline(say, { thinking: true })).toBe('Thinking')
    expect(workingHeadline(say, { goal: true })).toBe('Working on goal')
    expect(workingHeadline(say, { waitingOn: [{ name: 'pnpm test', isCommand: true }] })).toBe('Waiting on pnpm test')
    expect(
      workingHeadline(say, {
        waitingOn: [
          { name: 'pnpm test', isCommand: true },
          { name: 'pnpm build', isCommand: true },
        ],
      }),
    ).toBe('Running 2 commands')
    expect(workingHeadline(say, { waitingOn: [{ name: 'Reviewer' }, { name: 'Tester' }] })).toBe('Waiting on 2 agents')
  })

  it('translates cleanly into Indonesian', () => {
    expect(workingHeadline(id, { elapsed: '5s' })).toBe('Sudah bekerja 5s')
    expect(workingHeadline(id, { goal: true, elapsed: '1m' })).toBe('Sudah mengerjakan goal 1m')
    expect(outcomeHeadline('worked', id, '1m 23s')).toBe('Dikerjakan selama 1m 23s')
    expect(outcomeHeadline('failed', id, '8s')).toBe('Gagal setelah 8s')
  })
})

describe('turnOutcome', () => {
  it('only returns stopped or failed on explicit evidence, never from a missing result', () => {
    expect(turnOutcome()).toBe('worked')
    expect(turnOutcome({ isLast: true, threadState: 'idle' })).toBe('worked')
    expect(turnOutcome({ isLast: true, threadState: 'restored' })).toBe('worked')
    expect(turnOutcome({ resultInterrupted: true })).toBe('stopped')
    expect(turnOutcome({ endedStopped: true })).toBe('stopped')
    expect(turnOutcome({ isLast: true, threadState: 'stopped' })).toBe('stopped')
    expect(turnOutcome({ isLast: true, threadStopped: true })).toBe('stopped')
    expect(turnOutcome({ resultFailed: true })).toBe('failed')
    expect(turnOutcome({ endedFailed: true })).toBe('failed')
    expect(turnOutcome({ isLast: true, threadState: 'failed' })).toBe('failed')
    expect(turnOutcome({ isLast: true, threadFailed: true })).toBe('failed')
    // Live thread state never rewrites an earlier turn's outcome.
    expect(turnOutcome({ isLast: false, threadState: 'stopped', threadStopped: true })).toBe('worked')
    expect(turnOutcome({ isLast: false, threadState: 'failed', threadFailed: true })).toBe('worked')
  })
})

describe('outcomeHeadline', () => {
  it('formats ChatGPT-style worked, stopped, and failed summaries with and without duration', () => {
    expect(outcomeHeadline('worked', say, '22s')).toBe('Worked for 22s')
    expect(outcomeHeadline('worked', say, '1m 23s')).toBe('Worked for 1m 23s')
    expect(outcomeHeadline('worked', say, '<1s')).toBe('Worked for <1s')
    expect(outcomeHeadline('worked', say)).toBe('Worked')
    expect(outcomeHeadline('stopped', say, '12s')).toBe('Stopped after 12s')
    expect(outcomeHeadline('stopped', say)).toBe('Stopped')
    expect(outcomeHeadline('failed', say, '8s')).toBe('Failed after 8s')
    expect(outcomeHeadline('failed', say)).toBe('Failed')
  })
})

describe('formatDuration', () => {
  it('formats sub-second, second, exact minute/hour, and mixed durations cleanly', () => {
    expect(formatDuration(0)).toBe('<1s')
    expect(formatDuration(450)).toBe('<1s')
    expect(formatDuration(999)).toBe('<1s')
    expect(formatDuration(1000)).toBe('1s')
    expect(formatDuration(35_000)).toBe('35s')
    expect(formatDuration(60_000)).toBe('1m')
    expect(formatDuration(65_000)).toBe('1m 5s')
    expect(formatDuration(768_000)).toBe('12m 48s')
    expect(formatDuration(3_600_000)).toBe('1h')
    expect(formatDuration(3_900_000)).toBe('1h 5m')
  })
})

describe('isTurnThinking', () => {
  it('detects when the turn is thinking vs running a tool vs finished', () => {
    expect(isTurnThinking([{ kind: 'user', text: 'hi' }])).toBe(true)
    expect(
      isTurnThinking([
        { kind: 'user', text: 'hi' },
        { kind: 'thinking', text: 'Let me check' },
      ]),
    ).toBe(true)
    expect(
      isTurnThinking([
        { kind: 'user', text: 'hi' },
        { kind: 'tool-use', toolUseId: 'a', name: 'Read', summary: 'a.ts' },
      ]),
    ).toBe(false)
    expect(
      isTurnThinking([
        { kind: 'user', text: 'hi' },
        { kind: 'tool-use', toolUseId: 'a', name: 'Read', summary: 'a.ts' },
        { kind: 'tool-result', toolUseId: 'a', isError: false, summary: '' },
        { kind: 'thinking', text: 'Now I see' },
      ]),
    ).toBe(true)
    expect(
      isTurnThinking([
        { kind: 'user', text: 'hi' },
        { kind: 'text', text: 'Here is the answer' },
      ]),
    ).toBe(false)
    expect(
      isTurnThinking([
        { kind: 'user', text: 'hi' },
        { kind: 'result', isError: false, text: 'Done.', costUsd: null },
      ]),
    ).toBe(false)
  })
})

describe('toolCountsLine', () => {
  it('says what the calls did, commands first', () => {
    expect(toolCountsLine(['execute', 'edit', 'read', 'execute', 'edit', 'edit', 'search'], say)).toBe(
      'Ran 2 commands, changed 3 files, read a file',
    )
    expect(toolCountsLine(['read', 'read'], say)).toBe('Read 2 files')
    expect(toolCountsLine(['search', 'think'], say)).toBe('')
  })
  it('has Indonesian words', () => {
    expect(toolCountsLine(['execute'], id)).toBe('1 perintah dijalankan')
  })
})

describe('statusLine', () => {
  it('names the latest call or thought only while no row does, and keeps every other word', () => {
    const call = { call: 'Run tests', thinking: true }
    const rows = { callShown: true, thoughtShown: true }
    expect(statusLine(say, { ...call, clockShown: true }, '3s')).toBe('Run tests')
    expect(statusLine(say, { ...call, ...rows, clockShown: true }, '3s')).toBeNull()
    expect(statusLine(say, { ...call, ...rows }, '3m 00s')).toBe('Working for 3m 00s')
    expect(statusLine(say, { ...call, ...rows, compacting: true, clockShown: true })).toBe('Compacting context…')
    expect(statusLine(say, { ...call, ...rows, waitingOn: [{ name: 'Explore' }], clockShown: true }, '3s')).toBe(
      'Waiting on Explore',
    )
    expect(statusLine(say, { ...call, ...rows, paused: 'person' }, '3s')).toBe('Waiting for you · worked 3s')
    expect(statusLine(say, { sending: true, ...rows })).toBe('Sending…')
    // The two are told apart: a call on its row does not hide the thought that has none.
    expect(statusLine(say, { ...call, callShown: true, clockShown: true })).toBe('Thinking')
  })

  it('says that the turn works under a message sent into it, with nothing after it yet', () => {
    expect(statusLine(say, { messageLast: true, clockShown: true }, '3s')).toBe('Working')
    expect(statusLine(say, { messageLast: true }, '3s')).toBe('Working for 3s')
  })

  it('carries the call’s mark and button only with the call’s words', () => {
    const call = { call: 'Run tests' }
    expect(saysCall(call)).toBe(true)
    for (const other of [
      { callShown: true },
      { paused: 'person' as const },
      { compacting: true },
      { held: 'Waiting' },
      { offline: true },
      { sending: true },
      { starting: true },
    ])
      expect(saysCall({ ...call, ...other })).toBe(false)
  })

  it('leaves the time to the top of the turn while that is in view, and says it once it is not', () => {
    expect(statusLine(say, { goal: true, clockShown: true }, '2h 05m')).toBeNull()
    expect(statusLine(say, { clockShown: true }, '3s')).toBeNull()
    expect(statusLine(say, { call: 'Run tests', clockShown: true }, '3s')).toBe('Run tests')
    expect(statusLine(say, { goal: true }, '2h 05m')).toBe('Working on goal for 2h 05m')
    expect(statusLine(say, { thinking: true, clockShown: true }, '3s')).toBe('Thinking')
    expect(statusLine(say, { compacting: true }, '3m 00s')).toBe('Compacting context… · 3m 00s')
    expect(statusLine(say, { call: 'Run tests' }, '3m 00s')).toBe('Run tests · 3m 00s')
    expect(statusLine(say, { waitingOn: [{ name: 'Explore' }] }, '3m 00s')).toBe('Waiting on Explore · 3m 00s')
  })

  it('says the phase of a turn with no time to count, and why one is not moving', () => {
    expect(statusLine(say, { sending: true }, '9s')).toBe('Sending…')
    expect(statusLine(say, { starting: true }, '9s')).toBe('Starting…')
    expect(statusLine(say, { held: 'Waiting for the screen', compacting: true }, '9s')).toBe('Waiting for the screen')
  })

  it('says only what an unreachable host last knew, and nothing under a top line that already does', () => {
    expect(statusLine(say, { offline: true, goal: true }, '9s')).toBe('Last known · Working on goal')
    expect(statusLine(say, { offline: true, clockShown: true })).toBeNull()
  })

  it('reads in Indonesian', () => {
    expect(statusLine(id, { goal: true }, '2h 05m')).toBe(workingHeadline(id, { goal: true, elapsed: '2h 05m' }))
    expect(statusLine(id, { goal: true }, '2h 05m')).not.toBe('Working on goal for 2h 05m')
  })
})

describe('pausedHeadline', () => {
  it('says who the turn waits for and what it worked until then', () => {
    expect(pausedHeadline(say, 'person', '14m 37s')).toBe('Waiting for you · worked 14m 37s')
    expect(pausedHeadline(say, 'limit', '14m 37s')).toBe('Paused · worked 14m 37s')
    expect(pausedHeadline(id, 'person', '14m 37s')).not.toBe('Waiting for you · worked 14m 37s')
    expect(pausedHeadline(say, 'person')).toBe('Waiting for you')
  })
})
