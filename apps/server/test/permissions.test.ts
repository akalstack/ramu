import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentEvent, type AgentSettings, type AgentSessionState } from '@ramu/shared/types'
import {
  alwaysAskHooks,
  claudeHooks,
  createCanUseTool,
  readOnlyBashHooks,
  readsInWorkspace,
  rememberPolicyAsks,
} from '../src/agent/permissions'
import type { PendingRequest } from '../src/agent/types'

function fixture(access: AgentSettings['access']) {
  const pending = new Map<string, PendingRequest>()
  const events: AgentEvent[] = []
  const states: AgentSessionState[] = []
  const canUseTool = createCanUseTool({
    settings: { ...DEFAULT_AGENT_SETTINGS, access },
    pending,
    record: (event) => events.push(event),
    setState: (state) => states.push(state),
  })
  const call = (name: string, input: Record<string, unknown> = {}) =>
    canUseTool(name, input, { signal: new AbortController().signal, toolUseID: name, requestId: name })
  return { pending, events, states, call, canUseTool }
}

it('Auto permits direct and discovered Ramu tools without interrupting the turn', async () => {
  const { call, pending, events, states } = fixture('auto')
  for (const [tool, input] of [
    ['tool_invoke', { name: 'memory_search', arguments: { query: 'project' } }],
    ['thread_start', { prompt: 'Review the changes' }],
    ['routine_create', { prompt: 'Review tomorrow' }],
    ['memory_save', { content: 'Use pnpm' }],
    ['ask_user', { questions: [] }],
  ] as const) {
    expect(await call(`mcp__ramu__${tool}`, input)).toEqual({ behavior: 'allow', updatedInput: input })
  }
  expect(pending.size).toBe(0)
  expect(events).toEqual([])
  expect(states).toEqual([])
})

it.each(['auto', 'edits'] as const)('%s still asks for commands and tools from other MCP servers', async (access) => {
  for (const name of ['Bash', 'mcp__external__tool_invoke', 'mcp__ramu_other__memory_save']) {
    const { call, pending, events, states } = fixture(access)
    const result = call(name, { command: 'do something' })
    expect(events).toEqual([expect.objectContaining({ kind: 'permission-request', toolName: name })])
    expect(states).toEqual(['needs-input'])
    const request = [...pending.values()][0]!
    request.resolve({ behavior: 'deny', message: 'Declined' })
    expect(await result).toMatchObject({ behavior: 'deny' })
  }
})

it('Allow edits keeps approval for Ramu mutations, and Full access permits them', async () => {
  const edits = fixture('edits')
  const result = edits.call('mcp__ramu__tool_invoke', { name: 'pull_request_merge', arguments: {} })
  expect(edits.events).toEqual([expect.objectContaining({ kind: 'permission-request' })])
  ;[...edits.pending.values()][0]!.resolve({ behavior: 'deny', message: 'Declined' })
  expect(await result).toMatchObject({ behavior: 'deny' })
  expect(await fixture('full').call('mcp__ramu__tool_invoke')).toMatchObject({ behavior: 'allow' })
})

it('Auto keeps native questions as questions rather than approving them', async () => {
  const { call, pending, events } = fixture('auto')
  const result = call('AskUserQuestion', { questions: [] })
  expect(events).toEqual([expect.objectContaining({ kind: 'question' })])
  ;[...pending.values()][0]!.resolve({ behavior: 'allow', updatedInput: { answers: {} } })
  expect(await result).toMatchObject({ updatedInput: { answers: {} } })
})

it('uses Claude SDK command suggestions and preserves the native once-only restriction', async () => {
  const { canUseTool, events, pending } = fixture('edits')
  const result = canUseTool(
    'Bash',
    { command: 'npm run test --watch' },
    {
      signal: new AbortController().signal,
      toolUseID: 'x',
      requestId: 'x',
      suppressAlwaysAllowRule: true,
      suggestions: [
        {
          type: 'addRules',
          behavior: 'allow',
          destination: 'localSettings',
          rules: [
            { toolName: 'Bash', ruleContent: 'npm run test *' },
            { toolName: 'Bash', ruleContent: 'rm *' },
          ],
        },
      ],
    },
  )
  expect(events[0]).toMatchObject({ approvalOnceOnly: true, approvalPatterns: ['npm run test *'] })
  ;[...pending.values()][0]!.resolve({ behavior: 'deny', message: 'Declined' })
  await result
})

it('edits does not prompt again for computer or browser tools', async () => {
  const { call, pending, events } = fixture('edits')
  for (const [tool, input] of [
    ['computer_observe', {}],
    ['browser_navigate', { url: 'https://example.com' }],
    ['tool_invoke', { name: 'computer_click', arguments: {} }],
  ] as const)
    expect(await call(`mcp__ramu__${tool}`, input)).toEqual({ behavior: 'allow', updatedInput: input })
  expect(pending.size).toBe(0)
  expect(events).toEqual([])
})

function fullAccess() {
  const pending = new Map<string, PendingRequest>()
  const events: AgentEvent[] = []
  const policyAsks = new Set<string>()
  const canUseTool = createCanUseTool({
    settings: { ...DEFAULT_AGENT_SETTINGS, access: 'full' },
    pending,
    record: (event) => events.push(event),
    setState: () => {},
    policyAsks,
  })
  const hooks = claudeHooks(...rememberPolicyAsks(policyAsks, alwaysAskHooks()))!
  const preToolUse = (command: string, toolUseID: string) =>
    hooks.PreToolUse![0]!.hooks[0]!(
      { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, tool_use_id: toolUseID } as never,
      toolUseID,
      { signal: new AbortController().signal },
    )
  return { pending, events, canUseTool, preToolUse }
}

it('Full access allows what Claude itself still asks about, such as a path outside the working directories', async () => {
  const { canUseTool, events, pending } = fullAccess()
  const input = { file_path: '/private/tmp/claude-501/images/5.png' }
  expect(
    await canUseTool('Read', input, {
      signal: new AbortController().signal,
      toolUseID: 'read-1',
      requestId: 'read-1',
      decisionReason: 'Path is outside allowed working directories',
      blockedPath: input.file_path,
    }),
  ).toEqual({ behavior: 'allow', updatedInput: input })
  expect(
    await canUseTool(
      'Write',
      { file_path: '/etc/hosts' },
      { signal: new AbortController().signal, toolUseID: 'w', requestId: 'w' },
    ),
  ).toMatchObject({ behavior: 'allow' })
  expect(events).toEqual([])
  expect(pending.size).toBe(0)
})

it('Full access still asks once when one of Ramu’s policy hooks asked, and says why', async () => {
  const { canUseTool, events, pending, preToolUse } = fullAccess()
  await preToolUse('vercel deploy --prod', 'deploy-1')
  const result = canUseTool(
    'Bash',
    { command: 'vercel deploy --prod' },
    {
      signal: new AbortController().signal,
      toolUseID: 'deploy-1',
      requestId: 'deploy-1',
      decisionReason: 'Deploys to production',
    },
  )
  expect(events[0]).toMatchObject({
    kind: 'permission-request',
    approvalOnceOnly: true,
    approvalPatterns: undefined,
    approvalFullAccess: { reason: 'Deploys to production' },
  })
  expect((events[0] as { detail: string }).detail).not.toContain('Deploys to production')
  ;[...pending.values()][0]!.resolve({ behavior: 'deny', message: 'Declined' })
  expect(await result).toMatchObject({ behavior: 'deny' })
  // A command the hooks let through, asked by Claude afterwards, runs without a card.
  await preToolUse('rm -rf dist', 'rm-1')
  expect(
    await canUseTool(
      'Bash',
      { command: 'rm -rf dist' },
      { signal: new AbortController().signal, toolUseID: 'rm-1', requestId: 'rm-1' },
    ),
  ).toMatchObject({ behavior: 'allow' })
  expect(events).toHaveLength(1)
})

it('closes a card as expired when Claude withdraws the call, so it never keeps live buttons', async () => {
  const { canUseTool, events, pending } = fixture('edits')
  const abort = new AbortController()
  void canUseTool('Read', { file_path: '/tmp/x' }, { signal: abort.signal, toolUseID: 'r', requestId: 'r' })
  const requestId = (events[0] as { requestId: string }).requestId
  abort.abort()
  expect(pending.size).toBe(0)
  expect(events[1]).toEqual({ kind: 'request-resolved', requestId, outcome: 'expired' })
})

it('asks before a production deploy at every access level, and leaves every other command to the access level', async () => {
  const hooks = claudeHooks({ PreToolUse: [] }, alwaysAskHooks())!
  const hook = hooks.PreToolUse![0]!.hooks[0]!
  const run = (command: string) =>
    hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } } as never, 'id', {
      signal: new AbortController().signal,
    })
  expect(await run('cd web && vercel deploy --prod')).toMatchObject({
    hookSpecificOutput: { permissionDecision: 'ask', permissionDecisionReason: 'Deploys to production' },
  })
  // As T3 Code: the agent's own checks decide the rest (Claude's safety checks, Codex's judgement).
  expect(await run('vercel deploy')).toEqual({})
  expect(await run('rm -rf dist')).toEqual({})
  expect(await run('git push --force')).toEqual({})
  expect(claudeHooks(undefined, undefined)).toBeUndefined()
})

it('lets a read-only reviewer run commands that only read, anywhere, and refuses the rest with the reason', async () => {
  const hook = readOnlyBashHooks().PreToolUse![0]!.hooks[0]!
  const decide = async (command: string) =>
    (
      (await hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } } as never, 'id', {
        signal: new AbortController().signal,
      })) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason?: string } }
    ).hookSpecificOutput
  for (const command of [
    'cd /Users/me/project && git log --oneline -5 | wc -l',
    'git diff HEAD~3 -- src',
    'cat package.json | head -50',
    'ls apps packages 2>/dev/null',
    'grep -rn TODO /abs/repo/src',
  ])
    expect((await decide(command)).permissionDecision, command).toBe('allow')
  for (const command of [
    'pnpm test',
    'rm -rf dist',
    'git commit -m x',
    'git diff --output=patch.txt',
    'echo hi > notes.md',
    'cat .env',
    'bash -c "ls"',
  ]) {
    const decision = await decide(command)
    expect(decision.permissionDecision, command).toBe('deny')
    expect(decision.permissionDecisionReason).toMatch(/read-only reviewer/)
  }
})

it('keeps file-changing tools away from a read-only session while Bash is decided by command', async () => {
  const pending = new Map<string, PendingRequest>()
  const canUseTool = createCanUseTool({
    settings: { ...DEFAULT_AGENT_SETTINGS, access: 'edits' },
    pending,
    record: () => {},
    setState: () => {},
    readOnly: true,
  })
  const call = (name: string, input: Record<string, unknown>) =>
    canUseTool(name, input, { signal: new AbortController().signal, toolUseID: name, requestId: name })
  expect(await call('Edit', {})).toMatchObject({ behavior: 'deny' })
  expect(await call('Bash', { command: 'git status' })).toMatchObject({ behavior: 'allow' })
  expect(await call('Bash', { command: 'npm install' })).toMatchObject({ behavior: 'deny' })
  expect(pending.size).toBe(0)
})

it('lets run_script through without a second card, since the gateway asks for each call inside it', async () => {
  const { call, pending, events } = fixture('edits')
  expect(await call('mcp__ramu__run_script', { code: 'return 1' })).toMatchObject({ behavior: 'allow' })
  expect(pending.size).toBe(0)
  expect(events).toEqual([])
})

it('Auto lets a read-only command run in the thread folder or a project, and asks elsewhere or for changes', async () => {
  const roots = ['/work/ramu', '/work/shop']
  expect(readsInWorkspace('cd /work/ramu && git status --short && git log --oneline -3', '/tmp/chat', roots)).toBe(true)
  expect(readsInWorkspace('cd apps && ls', '/work/ramu', roots)).toBe(true)
  expect(readsInWorkspace('cd /work/shop/web && git diff', '/tmp/chat', roots)).toBe(true)
  // Outside the thread's folder and every project, a folder's own Git configuration is not one the person added.
  expect(readsInWorkspace('cd /tmp/download && git status', '/work/ramu', roots)).toBe(false)
  expect(readsInWorkspace('cd .. && git log', '/work/ramu', roots)).toBe(false)
  expect(readsInWorkspace('cd ~/elsewhere && ls', '/work/ramu', roots)).toBe(false)
  // Changes still ask, wherever they run.
  expect(readsInWorkspace('cd /work/ramu && git commit -m x', '/tmp/chat', roots)).toBe(false)
  expect(readsInWorkspace('cd /work/ramu && rm -rf apps', '/tmp/chat', roots)).toBe(false)

  const pending = new Map<string, PendingRequest>()
  const events: AgentEvent[] = []
  const canUseTool = createCanUseTool({
    settings: { ...DEFAULT_AGENT_SETTINGS, access: 'auto' },
    pending,
    record: (event) => events.push(event),
    setState: () => {},
    cwd: '/tmp/chat',
    projectRoots: () => roots,
  })
  const input = { command: 'cd /work/ramu && git status --short' }
  const options = { signal: new AbortController().signal, toolUseID: 'bash', requestId: 'bash' }
  expect(await canUseTool('Bash', input, options)).toEqual({ behavior: 'allow', updatedInput: input })
  expect(events).toEqual([])
  void canUseTool('Bash', { command: 'cd /work/ramu && git push' }, options)
  expect(events).toEqual([expect.objectContaining({ kind: 'permission-request' })])
})

it("Auto counts a project's own Git worktrees as the project when reading", () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-worktree-')))
  const project = join(base, 'ramu')
  const worktree = join(base, 'worktrees', 'fix', 'ramu')
  mkdirSync(join(project, '.git', 'worktrees', 'fix'), { recursive: true })
  mkdirSync(join(worktree, 'apps'), { recursive: true })
  writeFileSync(join(worktree, '.git'), `gitdir: ${join(project, '.git', 'worktrees', 'fix')}\n`)
  const stranger = join(base, 'stranger')
  mkdirSync(stranger)
  writeFileSync(join(stranger, '.git'), `gitdir: ${join(base, 'other', '.git', 'worktrees', 'x')}\n`)
  try {
    expect(readsInWorkspace(`cd ${worktree}/apps && git status`, '/tmp/chat', [project])).toBe(true)
    expect(readsInWorkspace(`cd ${stranger} && git status`, '/tmp/chat', [project])).toBe(false)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
