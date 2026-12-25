import { describe, expect, it } from 'vitest'
import { foldChatParts, type ChatBlock, type ToolResult } from '../src/chat/chatFolding'
import {
  approvalOutcome,
  matchResolvedApprovals,
  requestResolutions,
  resolvedApprovalDetail,
} from '../src/chat/resolvedApprovals'
import type { AgentEvent } from '../src/types'

describe('approvalOutcome', () => {
  it('distinguishes once, thread, saved scopes with pattern, denied, cancelled, expired and forgotten', () => {
    expect(approvalOutcome('allowed')).toMatchObject({
      state: 'allowed',
      savedScope: null,
      label: 'Allowed',
      detailLabel: 'Allowed once',
      markLabel: 'Allowed',
    })
    expect(approvalOutcome('allowed-project', 'Bash(pnpm test:*)')).toMatchObject({
      state: 'allowed',
      savedScope: 'project',
      label: 'Allowed for this repository',
      detailLabel: 'Allowed for this repository',
      markLabel: 'Allowed',
      pattern: 'Bash(pnpm test:*)',
    })
    expect(approvalOutcome('allowed-user', 'Bash(git status)')).toMatchObject({
      state: 'allowed',
      savedScope: 'user',
      label: 'Allowed for this user',
      pattern: 'Bash(git status)',
    })
    expect(approvalOutcome('allowed-thread', 'Bash(pnpm lint)')).toMatchObject({
      state: 'allowed',
      savedScope: null,
      label: 'Allowed in this thread',
      pattern: 'Bash(pnpm lint)',
    })
    expect(approvalOutcome('allowed-destination')).toMatchObject({
      state: 'allowed',
      savedScope: 'destination',
      label: 'Allowed for this destination',
    })
    expect(approvalOutcome('allowed-project-forgotten')).toMatchObject({
      state: 'allowed',
      savedScope: null,
      label: 'Allowed',
      detailLabel: 'Allowed',
    })
    expect(approvalOutcome('denied')).toMatchObject({
      state: 'denied',
      label: 'Denied',
      detailLabel: 'Denied',
      markLabel: 'Denied',
    })
    expect(approvalOutcome('cancelled')).toMatchObject({
      state: 'cancelled',
      label: 'Cancelled',
      markLabel: 'Cancelled',
    })
    expect(approvalOutcome('expired')).toMatchObject({
      state: 'expired',
      label: 'Expired',
      markLabel: 'Expired',
    })
    expect(approvalOutcome(undefined)).toMatchObject({
      state: 'expired',
      label: 'Expired',
      markLabel: 'Expired',
    })
  })
})

describe('resolvedApprovalDetail', () => {
  it('keeps the full unclipped command and preserves decisionReason without repeating a truncated command', () => {
    const fullCommand = `pnpm --filter @ramu/web test -- ${'very-long-argument-'.repeat(25)}end`
    const detail = resolvedApprovalDetail(
      {
        toolName: 'Bash',
        title: 'Allow Bash?',
        detail: `Runs outside the sandbox\n${fullCommand.slice(0, 120)}…`,
        approvalCommand: fullCommand,
        brief: { command: fullCommand, summary: 'Run web tests' },
      },
      'allowed',
    )
    expect(detail.toolName).toBe('Bash')
    expect(detail.target).toBe(fullCommand)
    expect(detail.targetKind).toBe('command')
    expect(detail.reasons).toEqual(['Runs outside the sandbox', 'Run web tests'])
    expect(detail.outcome.detailLabel).toBe('Allowed once')
  })

  it('extracts a file path and decision reason from older Read/Edit events without brief', () => {
    const fullPath =
      '/Volumes/Drive/Projects/akalstack/ramu/apps/web/src/views/agent/components/PermissionRequestCard.tsx'
    const detail = resolvedApprovalDetail(
      {
        toolName: 'Read',
        title: 'Allow Read?',
        detail: `Path is outside the working directory\n${fullPath}`,
      },
      'denied',
    )
    expect(detail.target).toBe(fullPath)
    expect(detail.targetKind).toBe('path')
    expect(detail.reasons).toEqual(['Path is outside the working directory'])
    expect(detail.outcome.state).toBe('denied')
  })

  it('extracts command from JSON detail and keeps Full access reason and review rule', () => {
    const detail = resolvedApprovalDetail(
      {
        toolName: 'Bash',
        title: 'git push --force',
        detail: JSON.stringify({ CommandLine: 'git push --force origin main' }),
        approvalFullAccess: { reason: 'Force-pushing can overwrite remote history' },
        approvalReviewRule: 'git push --force*',
      },
      'denied',
    )
    expect(detail.target).toBe('git push --force origin main')
    expect(detail.targetKind).toBe('command')
    expect(detail.fullAccess).toEqual({ reason: 'Force-pushing can overwrite remote history' })
    expect(detail.reviewRule).toBe('git push --force*')
  })
})

describe('matchResolvedApprovals', () => {
  it('matches by exact toolUseId first, even across parallel tool calls', () => {
    const reqA: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-a',
      toolUseId: 'tu-a',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'pnpm test',
      approvalCommand: 'pnpm test',
    }
    const reqB: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-b',
      toolUseId: 'tu-b',
      toolName: 'Edit',
      title: 'Allow Edit?',
      detail: '/repo/a.ts',
    }
    const events: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 'tu-a', name: 'Bash', summary: 'pnpm test' },
      { kind: 'tool-use', toolUseId: 'tu-b', name: 'Edit', summary: '/repo/a.ts' },
      reqB,
      { kind: 'request-resolved', requestId: 'req-b', outcome: 'denied' },
      reqA,
      { kind: 'request-resolved', requestId: 'req-a', outcome: 'allowed-project', pattern: 'Bash(pnpm test:*)' },
    ]
    const { byToolUseId, folded } = matchResolvedApprovals(events)
    expect(byToolUseId.get('tu-a')).toMatchObject({
      event: reqA,
      outcome: 'allowed-project',
      pattern: 'Bash(pnpm test:*)',
    })
    expect(byToolUseId.get('tu-b')).toMatchObject({ event: reqB, outcome: 'denied' })
    expect(folded.has(reqA)).toBe(true)
    expect(folded.has(reqB)).toBe(true)
    expect(requestResolutions(events).get('req-a')?.pattern).toBe('Bash(pnpm test:*)')
  })

  it('falls back to adjacency + tool name + input when toolUseId is absent (older hosts)', () => {
    const reqBefore: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-1',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'git status',
      approvalCommand: 'git status',
    }
    const reqAfter: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-2',
      toolName: 'Read',
      title: 'Allow Read?',
      detail: 'Outside workspace\n/etc/hosts',
    }
    const events: AgentEvent[] = [
      reqBefore,
      { kind: 'request-resolved', requestId: 'req-1', outcome: 'allowed' },
      { kind: 'tool-use', toolUseId: 't-1', name: 'Bash', summary: 'git status' },
      { kind: 'tool-use', toolUseId: 't-2', name: 'Read', summary: '/etc/hosts', input: '{"file_path":"/etc/hosts"}' },
      reqAfter,
      { kind: 'request-resolved', requestId: 'req-2', outcome: 'allowed' },
    ]
    const { byToolUseId, folded } = matchResolvedApprovals(events)
    expect(byToolUseId.get('t-1')?.event).toBe(reqBefore)
    expect(byToolUseId.get('t-2')?.event).toBe(reqAfter)
    expect(folded.size).toBe(2)
  })

  it('keeps unmatched, pending, hidden-tool, cross-turn, and non-tool approvals standalone instead of guessing', () => {
    const deniedNoTool: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-denied',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'rm -rf /tmp/foo',
    }
    const pendingReq: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-pending',
      toolUseId: 't-1',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'git diff',
    }
    const crossTurn: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-cross',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'git diff',
    }
    const hiddenToolReq: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-hidden',
      toolUseId: 't-hidden',
      toolName: 'mcp__ramu__thread_start',
      title: 'Start thread?',
      detail: 'Start a thread',
    }
    const events: AgentEvent[] = [
      { kind: 'tool-use', toolUseId: 't-1', name: 'Bash', summary: 'git diff' },
      pendingReq,
      deniedNoTool,
      { kind: 'request-resolved', requestId: 'req-denied', outcome: 'denied' },
      { kind: 'text', text: 'Done with first step.' },
      crossTurn,
      { kind: 'request-resolved', requestId: 'req-cross', outcome: 'allowed' },
      { kind: 'tool-use', toolUseId: 't-hidden', name: 'mcp__ramu__thread_start', summary: 'Start a thread' },
      hiddenToolReq,
      { kind: 'request-resolved', requestId: 'req-hidden', outcome: 'allowed' },
    ]
    const visible = new Set(['t-1'])
    const { byToolUseId, folded } = matchResolvedApprovals(events, visible)
    expect(byToolUseId.size).toBe(0)
    expect(folded.size).toBe(0)
  })
})

describe('foldChatParts with toolApprovals', () => {
  it('folds a completed tool with an allowed approval, and keeps one with a denied approval visible', () => {
    const allowedTool = { kind: 'tool-use' as const, toolUseId: 't-ok', name: 'Bash', summary: 'git status' }
    const deniedTool = { kind: 'tool-use' as const, toolUseId: 't-no', name: 'Bash', summary: 'git push' }
    const blocks: ChatBlock[] = [
      { kind: 'tools', tools: [allowedTool, deniedTool] },
      { kind: 'event', event: { kind: 'text', text: 'Finished.' } },
    ]
    const results = new Map<string, ToolResult>([
      ['t-ok', { kind: 'tool-result', toolUseId: 't-ok', isError: false, summary: 'clean' }],
      ['t-no', { kind: 'tool-result', toolUseId: 't-no', isError: false, summary: '' }],
    ])
    const approvals = new Map([
      [
        't-ok',
        {
          event: {
            kind: 'permission-request' as const,
            requestId: 'r-ok',
            toolName: 'Bash',
            title: '',
            detail: 'git status',
          },
          outcome: 'allowed',
        },
      ],
      [
        't-no',
        {
          event: {
            kind: 'permission-request' as const,
            requestId: 'r-no',
            toolName: 'Bash',
            title: '',
            detail: 'git push',
          },
          outcome: 'denied',
        },
      ],
    ])
    const [part] = foldChatParts([blocks], new Map(), results, approvals)
    expect(part!.folded).toEqual([{ kind: 'tools', tools: [allowedTool] }])
    expect(part!.kept).toEqual([{ kind: 'tools', tools: [deniedTool] }])
  })
})
