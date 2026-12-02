import { describe, expect, it } from 'vitest'
import { agentContent } from '@ramu/shared/chat/agentContent'
import { describeTools, toolFallbackTitle } from '../src/views/agent/lib/toolSummary'
import type { ToolUse } from '../src/views/agent/types'

const use = (over: Partial<ToolUse>) =>
  ({ kind: 'tool-use', toolUseId: '1', name: 'x', summary: '', ...over }) as ToolUse

describe('toolFallbackTitle', () => {
  it('names the tools a tool search loaded', () => {
    const search = use({ name: 'ToolSearch', summary: 'select:mcp__ramu__ask_user' })
    expect(toolFallbackTitle(search, false)).toBe('Loaded Ask user')
  })

  it('shows the tool name instead of its raw JSON input', () => {
    const call = use({ name: 'addWorklogToJiraIssue', summary: '{"cloudId":"abc","issueIdOrKey":"G-1"}' })
    expect(toolFallbackTitle(call, false)).toBe('Used addWorklogToJiraIssue')
  })

  it('leaves tools with a title or a readable summary alone', () => {
    expect(toolFallbackTitle(use({ title: 'Read file', summary: '{"a":1}' }), false)).toBeNull()
    expect(toolFallbackTitle(use({ name: 'Bash', summary: 'ls' }), false)).toBeNull()
  })
})

it('shows loaded tool references as their tool name', () => {
  expect(agentContent([{ type: 'tool_reference', tool_name: 'mcp__ramu__ask_user' }])).toEqual([
    { type: 'text', text: 'mcp__ramu__ask_user' },
  ])
})

describe('describeTools', () => {
  it('summarizes Antigravity tool groups consistently with Claude', () => {
    const read = (id: string, file: string, title: string): ToolUse => ({
      kind: 'tool-use',
      toolUseId: id,
      name: 'read',
      toolKind: 'read',
      title,
      summary: `{"AbsolutePath":"/repo/${file}"}`,
      input: `{"AbsolutePath":"/repo/${file}"}`,
      locations: [{ path: `/repo/${file}` }],
    })
    const exec = (id: string, command: string, title = command): ToolUse => ({
      kind: 'tool-use',
      toolUseId: id,
      name: 'execute',
      toolKind: 'execute',
      title,
      summary: `{"CommandLine":${JSON.stringify(command)}}`,
      input: `{"CommandLine":${JSON.stringify(command)}}`,
    })

    expect(
      describeTools(
        [
          read('r1', 'package.json', 'File package.json'),
          read('r2', 'tsconfig.json', 'File tsconfig.json'),
          read('r3', 'wrangler.toml', 'File wrangler.toml'),
          read('r4', 'README.md', 'File README.md'),
          exec('e1', 'git worktree list && git status --short && ls migrations/'),
          exec('e2', 'git diff --stat'),
          exec('e3', 'ls -la'),
        ],
        new Map(),
        false,
        '/repo',
      ),
    ).toBe('Read 4 files, Ran 3 commands')

    expect(
      describeTools(
        [read('r1', 'package.json', 'File package.json'), exec('e1', 'git status')],
        new Map(),
        false,
        '/repo',
      ),
    ).toBe('Read package.json, Ran git status')
  })
})
