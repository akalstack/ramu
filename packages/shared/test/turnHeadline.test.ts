import { describe, expect, it } from 'vitest'
import { turnCalls } from '../src/chat/agentActivity'
import { outcomeHeadline, workingHeadline, type TurnCall } from '../src/chat/turnHeadline'
import { translate } from '../src/i18n'
import type { AgentEvent } from '../src/types'

const say = (text: string, values?: Record<string, string>) => translate('en', text, values)
const edit = (subject: string, running = false): TurnCall => ({ kind: 'edit', subject, running })
const run = (subject: string, running = false): TurnCall => ({ kind: 'execute', subject, running })

describe('workingHeadline', () => {
  it('names the call now running with the time', () => {
    expect(
      workingHeadline([edit('a.ts'), edit('b.ts'), edit('a.ts'), edit('c.ts', true)], say, { elapsed: '12s' }),
    ).toBe('Editing 3 files · 12s')
    expect(workingHeadline([edit('a.ts', true)], say, { elapsed: '2s' })).toBe('Editing a file · 2s')
    expect(workingHeadline([run('pnpm --filter @ramu/web test', true)], say, { elapsed: '40s' })).toBe(
      'Running tests · 40s',
    )
    expect(workingHeadline([run('CI=1 npx vitest run', true)], say)).toBe('Running tests')
    expect(workingHeadline([run('cat test/app.test.ts', true)], say)).toBe('Running a command')
    expect(workingHeadline([{ kind: 'read', subject: 'a.ts', running: true }], say, { elapsed: '8s' })).toBe(
      'Reading · 8s',
    )
    expect(workingHeadline([{ kind: 'other', running: true }], say)).toBe('Using a tool')
  })

  it('falls back to Ramu’s own phrase while no call runs', () => {
    expect(workingHeadline([], say, { elapsed: '3s' })).toBe('On it · 3s')
    expect(workingHeadline([edit('a.ts')], say, { elapsed: '3s', goal: true })).toBe('On the goal · 3s')
  })

  it('reads in Indonesian', () => {
    const id = (text: string, values?: Record<string, string>) => translate('id', text, values)
    expect(workingHeadline([edit('a.ts'), edit('b.ts', true)], id, { elapsed: '5s' })).toBe('Mengedit 2 file · 5s')
    expect(outcomeHeadline([], id, '9s')).toBe('Dijawab · 9s')
  })
})

describe('outcomeHeadline', () => {
  it('names the turn by the files it changed before anything it ran or read', () => {
    const calls: TurnCall[] = [
      { kind: 'read', subject: 'a.ts', running: false },
      edit('a.ts'),
      edit('a.ts'),
      { kind: 'delete', subject: 'b.ts', running: false },
      run('pnpm test'),
    ]
    expect(outcomeHeadline(calls, say, '22s')).toBe('Changed 2 files · 22s')
    expect(outcomeHeadline([edit('a.ts')], say)).toBe('Changed a file')
  })

  it('counts commands, says when they ran tests, then files read and lookups', () => {
    expect(outcomeHeadline([run('ls'), run('git status'), run('git diff')], say, '1m 4s')).toBe(
      'Ran 3 commands · 1m 4s',
    )
    expect(outcomeHeadline([run('ls')], say)).toBe('Ran a command')
    expect(outcomeHeadline([run('ls'), run('go test ./...')], say)).toBe('Ran tests')
    expect(outcomeHeadline([{ kind: 'read', subject: 'a.ts', running: false }], say)).toBe('Read a file')
    expect(
      outcomeHeadline(
        [
          { kind: 'search', running: false },
          { kind: 'fetch', running: false },
        ],
        say,
      ),
    ).toBe('Looked things up')
    expect(
      outcomeHeadline(
        [
          { kind: 'other', running: false },
          { kind: 'other', running: false },
        ],
        say,
      ),
    ).toBe('Used 2 tools')
  })

  it('reads a turn without calls as answered', () => {
    expect(outcomeHeadline([{ kind: 'think', running: false }], say, '9s')).toBe('Answered · 9s')
  })
})

describe('turnCalls', () => {
  it('lists the main agent’s calls since the last message, running until their result', () => {
    const events: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 'old', name: 'Bash', summary: 'ls' },
      { kind: 'user', text: 'Fix it' },
      { kind: 'tool-use', toolUseId: 'a', name: 'Edit', summary: 'edit', locations: [{ path: 'src/a.ts' }] },
      { kind: 'tool-result', toolUseId: 'a', isError: false, summary: '' },
      { kind: 'tool-use', toolUseId: 'helper', name: 'Bash', summary: 'echo', agentId: 'h1' } as AgentEvent,
      { kind: 'user', text: 'and test it', steered: true } as AgentEvent,
      { kind: 'tool-use', toolUseId: 'b', name: 'Bash', summary: 'pnpm test' },
    ]
    expect(turnCalls(events)).toEqual([
      { kind: 'edit', subject: 'src/a.ts', running: false },
      { kind: 'execute', subject: 'pnpm test', running: true },
    ])
  })
})
