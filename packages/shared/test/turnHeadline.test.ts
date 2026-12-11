import { describe, expect, it } from 'vitest'
import { formatDuration, isTurnThinking, turnCalls } from '../src/chat/agentActivity'
import { outcomeHeadline, turnOutcome, workingHeadline, type TurnCall } from '../src/chat/turnHeadline'
import { translate } from '../src/i18n'
import type { AgentEvent } from '../src/types'

const say = (text: string, values?: Record<string, string>) => translate('en', text, values)
const id = (text: string, values?: Record<string, string>) => translate('id', text, values)
const edit = (subject: string, running = false, name = 'Edit'): TurnCall => ({ kind: 'edit', name, subject, running })
const run = (subject: string, running = false): TurnCall => ({ kind: 'execute', name: 'Bash', subject, running })

describe('workingHeadline', () => {
  it('names the specific call now running with sensible truncation and elapsed time', () => {
    // Finished edits in the same turn do not inflate the count of the single file being edited now.
    expect(workingHeadline([edit('src/a.ts'), edit('src/b.ts'), edit('src/c.ts', true)], say, { elapsed: '12s' })).toBe(
      'Editing c.ts · 12s',
    )
    expect(workingHeadline([edit('src/new.ts', true, 'Write')], say, { elapsed: '2s' })).toBe('Writing new.ts · 2s')
    expect(workingHeadline([{ kind: 'delete', subject: 'src/old.ts', running: true }], say)).toBe('Deleting old.ts')
    expect(workingHeadline([{ kind: 'move', subject: 'src/a.ts', running: true }], say)).toBe('Moving a.ts')
    expect(workingHeadline([run('pnpm --filter @ramu/web test', true)], say, { elapsed: '40s' })).toBe(
      'Running pnpm --filter @ramu/web test · 40s',
    )
    expect(
      workingHeadline(
        [run('cd /Volumes/Drive/worktrees/ramu && pnpm --filter @ramu/web --filter @ramu/shared test', true)],
        say,
      ),
    ).toBe('Running tests')
    expect(workingHeadline([run('cd /Users/me/repo && git status', true)], say)).toBe('Running git status')
    expect(workingHeadline([run('', true)], say)).toBe('Running command')
    expect(workingHeadline([{ kind: 'read', subject: 'src/app.ts', running: true }], say, { elapsed: '8s' })).toBe(
      'Reading app.ts · 8s',
    )
    expect(workingHeadline([{ kind: 'search', name: 'Grep', running: true }], say)).toBe('Searching files')
    expect(workingHeadline([{ kind: 'search', name: 'WebSearch', running: true }], say)).toBe('Searching the web')
    expect(
      workingHeadline([{ kind: 'fetch', subject: 'https://www.docs.github.com/en/actions', running: true }], say),
    ).toBe('Reading docs.github.com')
    expect(workingHeadline([{ kind: 'other', name: 'mcp__github__list_issues', running: true }], say)).toBe(
      'Using List issues',
    )
    expect(workingHeadline([{ kind: 'other', running: true }], say)).toBe('Using tool')
    expect(workingHeadline([{ kind: 'other', label: 'Searching memory', running: true }], say)).toBe('Searching memory')
  })

  it('handles parallel running tool calls clearly', () => {
    expect(workingHeadline([edit('a.ts', true), edit('b.ts', true), edit('a.ts', true)], say, { elapsed: '5s' })).toBe(
      'Editing 2 files · 5s',
    )
    expect(
      workingHeadline(
        [
          { kind: 'read', subject: 'a.ts', running: true },
          { kind: 'read', subject: 'b.ts', running: true },
          { kind: 'read', subject: 'c.ts', running: true },
        ],
        say,
      ),
    ).toBe('Reading 3 files')
    expect(workingHeadline([run('git status', true), run('git diff', true)], say)).toBe('Running 2 commands')
    expect(workingHeadline([run('vitest run a', true), run('vitest run b', true)], say)).toBe('Running tests')
    expect(workingHeadline([run('pnpm build', true), edit('src/app.ts', true)], say, { elapsed: '9s' })).toBe(
      'Editing app.ts (+1) · 9s',
    )
  })

  it('handles starting, thinking, waiting helpers, active goals, and fallback working', () => {
    expect(workingHeadline([], say, { starting: true })).toBe('Starting…')
    expect(workingHeadline([], say, { thinking: true, elapsed: '3s' })).toBe('Thinking · 3s')
    expect(workingHeadline([], say, { elapsed: '3s' })).toBe('Working · 3s')
    expect(workingHeadline([edit('a.ts')], say, { elapsed: '3s', goal: true })).toBe('Working on goal · 3s')
    expect(workingHeadline([], say, { waitingOn: [{ name: 'pnpm test', isCommand: true }], elapsed: '45s' })).toBe(
      'Waiting on pnpm test · 45s',
    )
    expect(
      workingHeadline([], say, {
        waitingOn: [
          { name: 'pnpm test', isCommand: true },
          { name: 'pnpm build', isCommand: true },
        ],
      }),
    ).toBe('Running 2 commands')
    expect(workingHeadline([], say, { waitingOn: [{ name: 'Reviewer' }, { name: 'Tester' }] })).toBe(
      'Waiting on 2 agents',
    )
  })

  it('translates cleanly into Indonesian', () => {
    expect(workingHeadline([edit('src/a.ts', true)], id, { elapsed: '5s' })).toBe('Mengedit a.ts · 5s')
    expect(workingHeadline([edit('a.ts', true), edit('b.ts', true)], id, { elapsed: '5s' })).toBe(
      'Mengedit 2 file · 5s',
    )
    expect(workingHeadline([], id, { thinking: true, elapsed: '3s' })).toBe('Lagi mikir · 3s')
    expect(workingHeadline([], id, { goal: true, elapsed: '1m' })).toBe('Mengerjakan goal · 1m')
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

describe('turnCalls & isTurnThinking', () => {
  it('lists the main agent’s calls in the latest turn, extracts command inputs, and marks calls done after result', () => {
    const events: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 'old', name: 'Bash', summary: 'ls' },
      { kind: 'user', text: 'Fix it' },
      { kind: 'tool-use', toolUseId: 'a', name: 'Edit', summary: 'edit', locations: [{ path: 'src/a.ts' }] },
      { kind: 'tool-result', toolUseId: 'a', isError: false, summary: '' },
      { kind: 'tool-use', toolUseId: 'helper', name: 'Bash', summary: 'echo', agentId: 'h1' } as AgentEvent,
      { kind: 'user', text: 'and test it', steered: true } as AgentEvent,
      {
        kind: 'tool-use',
        toolUseId: 'b',
        name: 'Bash',
        summary: 'Run tests',
        input: JSON.stringify({ command: 'pnpm test' }),
      },
    ]
    expect(turnCalls(events)).toEqual([
      { kind: 'edit', name: 'Edit', subject: 'src/a.ts', running: false },
      { kind: 'execute', name: 'Bash', subject: 'pnpm test', running: true },
    ])
    // Once a result arrives, an unclosed tool call no longer reports as running.
    expect(
      turnCalls([...events, { kind: 'result', isError: false, text: 'Done.', costUsd: null, at: 5000 }]).every(
        (call) => !call.running,
      ),
    ).toBe(true)
  })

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
