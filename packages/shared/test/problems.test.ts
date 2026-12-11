import { describe, expect, it } from 'vitest'
import { normalizeStack, problemBrief, redactDiagnostics, sortProblems, stackHash, type Problem } from '../src/problems'

const TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'

describe('stackHash', () => {
  const stack = (folder: string, line: number) =>
    [
      `TypeError: Cannot read properties of undefined (reading 'id')`,
      `    at openThread (${folder}/dist/index-AbC123xy9.js:${line}:17)`,
      `    at run (${folder}/dist/chunk-Zz99Yy88Q.js:${line + 4}:3)`,
    ].join('\n')

  it('matches one crash across builds, installs and line numbers', () => {
    const message = "TypeError: Cannot read properties of undefined (reading 'id')"
    expect(stackHash(message, stack('/Applications/Ramu.app/Contents', 120))).toBe(
      stackHash(message, stack('/Users/someone/ramu/apps/desktop', 98)),
    )
  })

  it('tells different failures apart', () => {
    const one = stackHash('TypeError: a is undefined', '    at first (/app/a.js:1:1)')
    expect(stackHash('TypeError: a is undefined', '    at second (/app/a.js:1:1)')).not.toBe(one)
    expect(stackHash('RangeError: too deep', '    at first (/app/a.js:1:1)')).not.toBe(one)
  })

  it('ignores numbers and quoted values that change between occurrences', () => {
    const frame = '    at load (/app/a.js:1:1)'
    expect(stackHash('Error: thread 1234 failed for "abc"', frame)).toBe(
      stackHash('Error: thread 98 failed for "xyz"', frame),
    )
  })

  it('reads web stacks without a folder or a port', () => {
    expect(normalizeStack('render@http://localhost:5173/assets/main-ab12CD34ef.js?v=3:10:2')).toBe('render@main.js')
  })
})

describe('redactDiagnostics', () => {
  it('redacts secrets in every nested string and key, and keeps the rest', () => {
    const value = redactDiagnostics({
      log: [`pushing with ${TOKEN}`, 'plain line'],
      env: { GITHUB_TOKEN: `${TOKEN}` },
      count: 3,
      nothing: null,
    })
    expect(JSON.stringify(value)).not.toContain(TOKEN)
    expect(value.log[1]).toBe('plain line')
    expect(value.count).toBe(3)
    expect(value.nothing).toBeNull()
  })
})

describe('sortProblems', () => {
  it('lists newest first by when each last happened', () => {
    const sorted = sortProblems([
      { id: 'old', lastAt: 1, status: 'open' as const },
      { id: 'repeated', lastAt: 9, status: 'open' as const },
      { id: 'fixed', lastAt: 5, status: 'fixed' as const },
    ])
    expect(sorted.map((entry) => entry.id)).toEqual(['repeated', 'fixed', 'old'])
  })
})

describe('problemBrief', () => {
  const problem: Problem = {
    id: '00000000-0000-4000-8000-000000000001',
    at: Date.UTC(2026, 11, 11, 9),
    lastAt: Date.UTC(2026, 11, 11, 10),
    category: 'stuck-thread',
    note: 'The thread kept saying Working after the reply ended',
    status: 'open',
    source: 'person',
    count: 1,
    threadId: 'thread-1',
    threadTitle: 'Fix login',
    screenshot: false,
    diagnostics: {
      collectedAt: 0,
      versions: { server: '1.2.0', serverBuild: 'abc', platform: 'darwin', arch: 'arm64' },
      log: ['started', 'stalled'],
      errors: [{ at: 0, text: 'Error: boom' }],
      thread: { state: 'running' },
    },
  }

  it('carries the note, the thread, the versions and the evidence', () => {
    const brief = problemBrief(problem)
    expect(brief).toContain('# Ramu problem: Stuck thread')
    expect(brief).toContain('> The thread kept saying Working')
    expect(brief).toContain('Fix login (thread-1)')
    expect(brief).toContain('server 1.2.0 (abc)')
    expect(brief).toContain('## Thread')
    expect(brief).toContain('Error: boom')
    expect(brief).toContain('stalled')
    expect(brief).not.toContain('## Stack')
  })
})
