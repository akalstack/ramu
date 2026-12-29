import { describe, expect, it } from 'vitest'
import {
  approvalInThread,
  approvalView,
  approvalWhere,
  firstParagraph,
  settledApprovalSubject,
} from '../src/approvalCard'
import { threadStartBrief, toolApprovalBrief } from '../src/approvalBrief'
import type { AgentEvent } from '../src/types'

type Request = Extract<AgentEvent, { kind: 'permission-request' }>
const request = (fields: Partial<Request>): Request => ({
  kind: 'permission-request',
  requestId: 'r1',
  toolName: 'Tool',
  title: 'Allow Tool?',
  detail: '',
  ...fields,
})

const PROMPT = `Add a thread_board tool so agents can read the threads they started.

**Who may read what:**
- A thread it started
- Never the person's own threads

## Done when
Tests pass.`

describe('settledApprovalSubject', () => {
  const say = (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_match, key: string) => values[key] ?? '')
  const settled = (fields: Partial<Request>) => settledApprovalSubject(approvalView(request(fields)), say)

  it('names what was asked for without the “Allow …?” that the outcome before it says', () => {
    expect(settled({ toolName: 'mcp__maps__search', title: 'Allow maps: search?' })).toBe('maps: search')
    expect(
      settled({ toolName: 'mcp__maps__search', title: 'Allow maps: search?', brief: { subject: 'Bandung' } }),
    ).toBe('maps: search: Bandung')
    expect(settled({ toolName: 'Bash', title: 'Run the tests', approvalCommand: 'pnpm test' })).toBe('pnpm test')
  })
})

describe('firstParagraph', () => {
  it('keeps the first paragraph of prose and leaves headings out', () => {
    expect(firstParagraph('# Title\n\nFirst line\nsecond line\n\nLater')).toBe('First line\nsecond line')
  })

  it('cuts a long paragraph on a word and says so', () => {
    const text = firstParagraph('word '.repeat(200), 40)
    expect(text.length).toBeLessThanOrEqual(41)
    expect(text.endsWith('word…')).toBe(true)
  })

  it('keeps at most three lines', () => {
    expect(firstParagraph('a\nb\nc\nd')).toBe('a\nb\nc…')
  })
})

describe('threadStartBrief', () => {
  it('carries the provider on the model fact so the card shows its logo', () => {
    const brief = threadStartBrief([{ prompt: PROMPT, project: 'ramu' }], { model: 'GPT-5.5', provider: 'codex' })
    expect(brief.facts).toContainEqual({ kind: 'model', text: 'GPT-5.5', provider: 'codex' })
  })

  it('asks in plain words, names the thread, and lists only the facts that are set', () => {
    const brief = threadStartBrief(
      [{ prompt: PROMPT, title: 'Add thread_board tool for agents', project: 'ramu', checkout: 'worktree' }],
      { model: 'Opus 5.5', effort: 'high', access: 'auto' },
    )
    expect(brief.question).toEqual({ text: 'Start a thread in {0}?', values: { '0': 'ramu' } })
    expect(brief.subject).toBe('Add thread_board tool for agents')
    expect(brief.facts).toEqual([
      { kind: 'project', text: 'ramu' },
      { kind: 'checkout', text: 'Separate worktree' },
      { kind: 'model', text: 'Opus 5.5 · high' },
      { kind: 'access', text: 'Auto' },
    ])
    expect(brief.summary).toBe('Add a thread_board tool so agents can read the threads they started.')
    expect(brief.details).toBe(PROMPT)
    expect(brief.detailsAs).toBe('markdown')
  })

  it('summarizes with the goal when there is one', () => {
    const brief = threadStartBrief([{ prompt: PROMPT, project: 'ramu', goal: 'thread_board works', readOnly: true }])
    expect(brief.summary).toBe('thread_board works')
    expect(brief.subject).toBe('Add a thread_board tool so agents can read the threads they…')
    expect(brief.facts).toContainEqual({ kind: 'checkout', text: 'Read-only' })
  })

  it('names the host for a thread on another host', () => {
    const brief = threadStartBrief([{ prompt: 'Fix it', project: 'api' }], { host: 'Studio' })
    expect(brief.question).toEqual({ text: 'Start a thread on {0}?', values: { '0': 'Studio' } })
    expect(brief.facts).toContainEqual({ kind: 'host', text: 'Studio' })
  })

  it('lists several threads by title, with each prompt in the details', () => {
    const brief = threadStartBrief([
      { prompt: 'One', title: 'First', project: 'web' },
      { prompt: 'Two', title: 'Second', project: 'phone' },
    ])
    expect(brief.question).toEqual({ text: 'Start {0} threads?', values: { '0': '2' } })
    expect(brief.summary).toBe('- **First**\n- **Second**')
    expect(brief.facts).toEqual([
      { kind: 'project', text: 'web' },
      { kind: 'project', text: 'phone' },
    ])
    expect(brief.details).toContain('### Second')
  })
})

describe('toolApprovalBrief', () => {
  it('shows a command as code, with what it is for', () => {
    expect(toolApprovalBrief('Bash', { command: 'pnpm test', description: 'Run the tests' })).toEqual({
      command: 'pnpm test',
      summary: 'Run the tests',
    })
  })

  it('counts the lines a file edit adds and removes', () => {
    const brief = toolApprovalBrief('Edit', { file_path: '/a/b.ts', old_string: 'x\ny', new_string: 'z' })
    expect(brief?.file).toEqual({ path: '/a/b.ts', added: 1, removed: 2 })
    expect(brief?.details).toBe('- x\n- y\n+ z')
    expect(brief?.detailsAs).toBe('code')
  })

  it('counts a new file by its lines', () => {
    expect(toolApprovalBrief('Write', { file_path: '/a.md', content: 'a\nb\nc' })?.file).toEqual({
      path: '/a.md',
      added: 3,
    })
  })

  it('names an MCP tool and its server, with its arguments as JSON', () => {
    const brief = toolApprovalBrief('mcp__github__create_issue', { title: 'Bug', labels: ['x'] })
    expect(brief?.question).toEqual({ text: 'Use {0} from {1}?', values: { '0': 'create_issue', '1': 'github' } })
    expect(brief?.facts).toEqual([{ kind: 'server', text: 'github' }])
    expect(brief?.summary).toBe('**title:** Bug')
    expect(brief?.detailsAs).toBe('code')
    expect(JSON.parse(brief!.details!)).toEqual({ title: 'Bug', labels: ['x'] })
  })

  it("reads Ramu's own thread_start call as a thread start", () => {
    const brief = toolApprovalBrief('mcp__ramu__thread_start', {
      threads: [{ prompt: PROMPT, project: 'ramu' }],
      model: 'gpt-5',
    })
    expect(brief?.question?.text).toBe('Start a thread in {0}?')
    expect(brief?.facts).toContainEqual({ kind: 'model', text: 'gpt-5' })
  })
})

describe('approvalView', () => {
  it('uses the brief when the asker gave one', () => {
    const brief = threadStartBrief([{ prompt: PROMPT, title: 'Archive tool', project: 'ramu' }])
    const view = approvalView(
      request({ toolName: 'starting a thread in ramu', title: 'Allow starting a thread in ramu?', brief }),
    )
    expect(view.icon).toBe('thread')
    expect(view.subject).toBe('Archive tool')
    expect(view.summary).toEqual({ kind: 'text', text: brief.summary })
    expect(view.details).toEqual({ kind: 'markdown', text: PROMPT })
    expect(view.label).toBe('Archive tool')
  })

  it("turns Ramu's own -ing asks into a plain question", () => {
    const view = approvalView(
      request({
        toolName: 'starting a thread in ramu',
        title: 'Allow starting a thread in ramu?',
        approvalOnceOnly: true,
        detail: `Title · ramu · new worktree\n${PROMPT}`,
      }),
    )
    expect(view.question).toEqual({ text: '{0}?', values: { '0': 'Start a thread in ramu' } })
    expect(view.icon).toBe('thread')
    expect(view.summary?.kind).toBe('text')
    expect(view.details?.kind).toBe('markdown')
  })

  it('gives known asks their own question', () => {
    const view = approvalView(
      request({ toolName: 'Computer use', title: 'Allow Computer use?', approvalOnceOnly: true, detail: 'Use Finder' }),
    )
    expect(view.question).toEqual({ text: 'Let this thread control this computer?' })
    expect(view.icon).toBe('computer')
  })

  it('shows an older command request as code, with the reason beside it', () => {
    const view = approvalView(
      request({
        toolName: 'Bash',
        title: 'Allow command?',
        detail: 'rm -rf build\nDeletes the build folder',
        approvalCommand: 'rm -rf build',
      }),
    )
    expect(view.icon).toBe('command')
    expect(view.summary).toEqual({ kind: 'code', text: 'rm -rf build' })
    expect(view.reason).toBe('Deletes the build folder')
    expect(view.details).toBeNull()
    expect(view.label).toBe('rm -rf build')
  })

  it('keeps a long command whole behind the details', () => {
    const command = Array.from({ length: 6 }, (_, index) => `echo ${index}`).join('\n')
    const view = approvalView(request({ toolName: 'Bash', approvalCommand: command, detail: command }))
    expect(view.summary).toEqual({ kind: 'code', text: 'echo 0\necho 1\necho 2…' })
    expect(view.details).toEqual({ kind: 'code', text: command })
  })

  it('shows a file write by its path and counts', () => {
    const view = approvalView(
      request({
        toolName: 'Write',
        detail: '/a.md',
        brief: toolApprovalBrief('Write', { file_path: '/a.md', content: 'a\nb' }),
      }),
    )
    expect(view.icon).toBe('file')
    expect(view.summary).toEqual({ kind: 'file', path: '/a.md', added: 2 })
    expect(view.details).toEqual({ kind: 'code', text: 'a\nb' })
  })
})

describe('approvalWhere', () => {
  it('names the host and the folder the agent works in, or whichever is known', () => {
    expect(approvalWhere('MacBook', '/Users/me/shop')).toBe('MacBook · /Users/me/shop')
    expect(approvalWhere('MacBook', undefined)).toBe('MacBook')
    expect(approvalWhere('', '/Users/me/shop')).toBe('/Users/me/shop')
  })
})

describe('approvalInThread', () => {
  it('offers Always in this thread only where the host can let the same request through again', () => {
    expect(approvalInThread({ approvalKey: 'Bash:pwd' })).toBe(true)
    expect(approvalInThread({ productionDeploy: true })).toBe(true)
    // Once-only requests (Ramu's guard, sensitive sends) carry no key, so they ask every time.
    expect(approvalInThread({})).toBe(false)
    expect(approvalInThread({ approvalKey: 'k', projectLocation: { name: 'shop', parent: '/code' } })).toBe(false)
    expect(approvalInThread({ approvalKey: 'k', hostLink: { name: 'Studio' } })).toBe(false)
    expect(
      approvalInThread({
        approvalKey: 'k',
        outward: { sensitive: ['card number'] } as unknown as NonNullable<
          Parameters<typeof approvalInThread>[0]['outward']
        >,
      }),
    ).toBe(false)
  })
})

describe('a card that links a host', () => {
  it('names both hosts in the question, so the missing direction is clear', () => {
    const event = {
      kind: 'permission-request' as const,
      requestId: 'r',
      toolName: 'linking Studio',
      detail: 'Agents on Mini cannot start threads on Studio yet.',
      title: 'Allow linking Studio?',
    }
    expect(approvalView({ ...event, hostLink: { name: 'Studio', fromName: 'Mini' } }).question).toEqual({
      text: 'Let agents on {0} start threads on {1}?',
      values: { '0': 'Mini', '1': 'Studio' },
    })
    // A card from an older host does not say where the agent runs.
    expect(approvalView({ ...event, hostLink: { name: 'Studio' } }).question.values).toEqual({ '0': event.title })
  })
})
