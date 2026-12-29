import { describe, expect, it } from 'vitest'
import { compactTools, summarizeTools, toolRowWords, type SummaryTool } from '../src/chat/toolSummary'

// Translation left out: the keys are the English copy, with their values filled in.
const say = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]))
const call = (name: string, extra: Partial<SummaryTool> = {}): SummaryTool => ({ name, running: false, ...extra })

describe('summarizeTools', () => {
  it('counts each tool in words, in the order it first appears', () => {
    expect(
      summarizeTools(
        [call('Bash'), call('Read'), call('Bash'), call('Read'), call('Read'), call('Edit'), call('WebSearch')],
        say,
      ),
    ).toBe('Ran 2 commands, read 3 files, edited 1 file, searched the web')
  })

  it('reads a lone call the agent gave a reason for as that reason, not its command', () => {
    expect(
      summarizeTools(
        [call('Bash', { subject: "sed -i '' 's/a/b/' x.ts && pnpm exec tsc", title: 'Typecheck the phone' })],
        say,
      ),
    ).toBe('Typecheck the phone')
    expect(
      summarizeTools(
        [call('Bash', { subject: 'pnpm test', title: 'Run the tests' }), call('Read', { subject: 'a.ts' })],
        say,
      ),
    ).toBe('Run the tests, read a.ts')
    // Two commands are counted; their reasons are in the rows inside.
    expect(summarizeTools([call('Bash', { title: 'One' }), call('Bash', { title: 'Two' })], say)).toBe('Ran 2 commands')
  })

  it('reads a kind still running in the present', () => {
    expect(summarizeTools([call('Bash'), call('Bash', { running: true }), call('Grep')], say)).toBe(
      'Running 2 commands, searched 1 pattern',
    )
  })

  it('names what a tool called once acted on, keeping counts for the rest', () => {
    expect(
      summarizeTools(
        [
          call('Bash', { subject: 'pnpm test\nsecond line' }),
          call('Read', { subject: 'a.ts' }),
          call('Read', { subject: 'b.ts' }),
        ],
        say,
      ),
    ).toBe('Ran pnpm test, read 2 files')
    expect(summarizeTools([call('Bash', { running: true, subject: 'pnpm build' })], say)).toBe('Running pnpm build')
    expect(summarizeTools([call('Bash', { subject: `echo ${'word '.repeat(20)}` })], say)).toMatch(
      /^Ran echo word( word)*…$/,
    )
  })

  it('names a tool outside the table by its own words, or by what it does', () => {
    expect(summarizeTools([call('mcp__jira__addWorklog'), call('mcp__jira__addWorklog')], say)).toBe(
      'Used AddWorklog ×2',
    )
    expect(summarizeTools([call('fs_remove', { kind: 'delete', title: 'old.log' })], say)).toBe('Deleted old.log')
  })

  it('puts Ramu’s own tools and viewed images in their own words', () => {
    const goal = { key: 'set_goal', done: 'Set a goal', running: 'Setting a goal', subject: 'Ship it' }
    expect(summarizeTools([call('mcp__ramu__set_goal', { ramu: goal })], say)).toBe('Set a goal Ship it')
    expect(
      summarizeTools([call('mcp__ramu__set_goal', { ramu: goal }), call('mcp__ramu__set_goal', { ramu: goal })], say),
    ).toBe('Set a goal ×2')
    expect(summarizeTools([call('view_image', { image: { name: 'shot.png' } })], say)).toBe('Viewed shot.png')
    expect(summarizeTools([call('view_image', { image: {} }), call('view_image', { image: {} })], say)).toBe(
      'Viewed 2 images',
    )
  })

  it('summarizes Antigravity groups and lone calls the same way as Claude', () => {
    expect(
      summarizeTools(
        [
          call('read', { kind: 'read', title: 'File package.json' }),
          call('read', { kind: 'read', title: 'File tsconfig.json' }),
          call('read', { kind: 'read', title: 'File schema.sql' }),
          call('read', { kind: 'read', title: 'File wrangler.toml' }),
          call('execute', { kind: 'execute', title: 'git worktree list && git status --short && ls migrations/' }),
          call('execute', { kind: 'execute', title: 'git diff --stat' }),
          call('execute', { kind: 'execute', title: 'ls -la' }),
        ],
        say,
      ),
    ).toBe('Read 4 files, ran 3 commands')
    expect(
      summarizeTools(
        [
          call('execute', { kind: 'execute', title: 'npx wrangler@4.156.2 d1 migrations apply --help' }),
          call('execute', { kind: 'execute', title: 'npx wrangler d1 list' }),
        ],
        say,
      ),
    ).toBe('Ran 2 commands')
    expect(summarizeTools([call('read', { kind: 'read', title: 'File package.json' })], say)).toBe('Read package.json')
    expect(
      summarizeTools([call('read', { kind: 'read', title: 'File package.json', subject: 'package.json' })], say),
    ).toBe('Read package.json')
    expect(
      summarizeTools(
        [call('execute', { kind: 'execute', title: 'git status', input: '{"CommandLine":"git status"}' })],
        say,
      ),
    ).toBe('Ran git status')
    expect(
      summarizeTools(
        [call('execute', { kind: 'execute', title: 'Git status check', input: '{"CommandLine":"git status"}' })],
        say,
      ),
    ).toBe('Git status check')
    expect(summarizeTools([call('execute', { kind: 'execute', title: 'Running run_command' })], say)).toBe(
      'Ran 1 command',
    )
    expect(summarizeTools([call('search', { kind: 'search', input: '{"Query":"toolSummary"}' })], say)).toBe(
      'Searched toolSummary',
    )
    expect(summarizeTools([call('other', { kind: 'other', title: 'Running exit_plan_mode' })], say)).toBe(
      'Used exit_plan_mode',
    )
  })

  it('summarizes OpenCode and Cursor tools and groups equivalent categories together', () => {
    expect(
      summarizeTools(
        [
          call('read', { kind: 'read', subject: 'src/a.ts' }),
          call('read_file', { kind: 'read', subject: 'src/b.ts' }),
          call('bash', { kind: 'execute', subject: 'pnpm lint' }),
          call('shell', { kind: 'execute', subject: 'pnpm test' }),
          call('Edit', { subject: 'a.ts' }),
          call('MultiEdit', { subject: 'b.ts' }),
          call('write', { kind: 'edit', subject: 'new.ts' }),
          call('grep', { kind: 'search', subject: 'TODO' }),
          call('glob', { kind: 'search', subject: '**/*.ts' }),
          call('webFetch', { kind: 'fetch', subject: 'https://example.com' }),
          call('webSearch', { kind: 'fetch', subject: 'vitest' }),
        ],
        say,
      ),
    ).toBe(
      'Read 2 files, ran 2 commands, edited 2 files, wrote new.ts, searched TODO, listed **/*.ts, fetched https://example.com, searched the web',
    )
    expect(summarizeTools([call('delete', { subject: 'a.log' }), call('delete', { subject: 'b.log' })], say)).toBe(
      'Deleted 2 files',
    )
    expect(summarizeTools([call('move', { subject: 'a.ts' }), call('rename', { subject: 'b.ts' })], say)).toBe(
      'Moved 2 files',
    )
  })
})

describe('skills and tool searches in a summary', () => {
  it('names the one skill used, even from input cut short, and counts several', () => {
    const skill = (name: string) => call('Skill', { subject: `{"skill":"${name}","args":"a long requ` })
    expect(summarizeTools([skill('review')], say)).toBe('Used skill review')
    expect(summarizeTools([call('Skill', { running: true, input: '{"skill":"review"}' })], say)).toBe(
      'Using skill review',
    )
    expect(summarizeTools([skill('review'), skill('deploy')], say)).toBe('Used 2 skills')
    expect(summarizeTools([call('Skill')], say)).toBe('Used a skill')
    expect(summarizeTools(compactTools([skill('review')]), say)).toBe('Used skill review')
  })

  it('writes later parts in lower case, leaves names as they are, and says tools were loaded', () => {
    expect(summarizeTools([call('Bash'), call('Bash'), call('ToolSearch'), call('Skill')], say)).toBe(
      'Ran 2 commands, loaded tools, used a skill',
    )
    expect(
      summarizeTools([call('Read', { subject: 'A.md' }), call('Bash', { title: 'GitHub checks', subject: 'gh' })], say),
    ).toBe('Read A.md, GitHub checks')
  })
})

describe('toolRowWords', () => {
  const words = (tool: { name: string; title?: string; summary: string }, running = false) =>
    toolRowWords(tool, 'other', running, say)

  it('lets the provider’s own title stand alone', () => {
    expect(words({ name: 'Bash', title: ' Find the callers ', summary: 'grep -rn renew src' })).toEqual({
      verb: '',
      subject: 'Find the callers',
    })
  })

  it('reads an untitled call as a verb and what it acted on, in the present while it runs', () => {
    expect(words({ name: 'Bash', summary: 'pnpm test' })).toEqual({ verb: 'Ran', subject: 'pnpm test' })
    expect(words({ name: 'Bash', summary: 'pnpm test' }, true)).toEqual({ verb: 'Running', subject: 'pnpm test' })
    expect(words({ name: 'Grep', summary: 'renew(' })).toEqual({ verb: 'Searched', subject: 'renew(' })
    expect(toolRowWords({ name: 'fs_remove', summary: 'old.log' }, 'delete', false, say)).toEqual({
      verb: 'Deleted',
      subject: 'old.log',
      code: true,
    })
  })

  it('words a failed untitled call as what it could not do, and leaves a provider title as sent', () => {
    expect(toolRowWords({ name: 'Bash', summary: 'pnpm test' }, 'execute', false, say, true)).toEqual({
      verb: 'Couldn’t run',
      subject: 'pnpm test',
      code: true,
      failureSaid: true,
    })
    expect(
      toolRowWords({ name: 'Bash', title: 'Run checks', summary: 'pnpm test' }, 'execute', false, say, true),
    ).toEqual({ verb: '', subject: 'Run checks' })
  })

  it('marks a command, path or pattern as code, but not a web search’s words or a provider title', () => {
    expect(toolRowWords({ name: 'Bash', summary: 'pnpm test' }, 'execute', false, say).code).toBe(true)
    expect(toolRowWords({ name: 'Grep', summary: 'renew(' }, 'search', false, say).code).toBe(true)
    expect(toolRowWords({ name: 'WebSearch', summary: 'expo fonts' }, 'search', false, say).code).toBeUndefined()
    expect(toolRowWords({ name: 'Bash', title: 'Run checks', summary: 'pnpm test' }, 'execute', false, say).code).toBe(
      undefined,
    )
    expect(toolRowWords({ name: 'mcp__jira__addWorklog', summary: 'A-1' }, 'other', false, say).code).toBeUndefined()
  })

  it('names the skill a call used', () => {
    expect(words({ name: 'Skill', summary: '{"skill":"review"}' })).toEqual({ verb: 'Used skill', subject: 'review' })
    expect(words({ name: 'Skill', summary: 'review' }, true)).toEqual({ verb: 'Using skill', subject: 'review' })
  })

  it('says what a tool search looked for, and names a tool whose summary is only its input', () => {
    expect(words({ name: 'ToolSearch', summary: 'query: "select:mcp__jira__addWorklog,Read"' })).toEqual({
      verb: 'Loaded',
      subject: 'AddWorklog, Read',
    })
    expect(words({ name: 'ToolSearch', summary: 'query: "browser"' }, true)).toEqual({
      verb: 'Searching tools',
      subject: '“browser”',
    })
    expect(words({ name: 'mcp__jira__addWorklog', summary: '{"issue":"A-1"}' })).toEqual({
      verb: 'Used',
      subject: 'AddWorklog',
    })
  })
})
