import { rowText } from './rowText'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { matchedApprovalsOf, toBlocks } from '../src/views/agent/lib/blocks'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { OpenRows } from '../src/views/agent/lib/openRows'
import { PermissionRequestCard, requestGone } from '../src/views/agent/components/PermissionRequestCard'
import type { AgentEvent } from '@ramu/shared/types'
import { threadStartBrief } from '@ramu/shared/approvalBrief'

vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string) => text,
  currentLanguage: () => 'en',
  formatLocale: () => 'en-US',
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<'button'> & { variant?: string; size?: string }) => createElement('button', props),
}))
vi.mock('../src/Menu', () => ({
  Menu: ({ label }: { label: string }) => createElement('button', null, label),
}))
vi.mock('../src/chat/MarkdownText', () => ({
  MarkdownText: ({ children }: { children: string }) => createElement('div', null, children),
}))
vi.mock('../src/workspace/addProject', () => ({ pickHostFolder: vi.fn() }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', isLocal: true, status: 'connected', invoke: vi.fn() }),
}))

const permissionEvent = (id: string, command = 'git status'): Extract<AgentEvent, { kind: 'permission-request' }> => ({
  kind: 'permission-request',
  requestId: id,
  toolName: 'Bash',
  title: command,
  detail: JSON.stringify({ CommandLine: command }),
})

describe('permission request visibility', () => {
  it('a request that is no longer pending is one quiet line with no buttons and no error', () => {
    const event = permissionEvent('req-stale', 'cat /private/tmp/5.png')
    for (const [outcome, label] of [
      ['expired', 'Expired'],
      ['denied', 'Denied'],
      [undefined, 'Expired'],
    ] as const) {
      const markup = renderToStaticMarkup(
        createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: false, outcome }),
      )
      expect(rowText(markup)).toMatch(new RegExp(`^${label} · `))
      expect(markup).not.toContain('Allow once')
      expect(markup).not.toContain('Deny<')
      expect(markup).not.toContain('role="alert"')
    }
    // An outcome recorded while the thread still shows it as waiting wins over the live buttons.
    const raced = renderToStaticMarkup(
      createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: true, outcome: 'expired' }),
    )
    expect(rowText(raced)).toMatch(/^Expired · /)
    expect(raced).not.toContain('Allow once')
  })

  it('reads the host refusing an answer as the request being gone, not as an error', () => {
    expect(requestGone(new Error('That request is no longer pending'))).toBe(true)
    expect(requestGone(new Error('This permission request is already closed.'))).toBe(true)
    expect(requestGone(new Error('This request can only be approved once.'))).toBe(false)
  })

  it('folds resolved approvals matching a tool call into its tool group, skips auto-allowed, and keeps unmatched approvals standalone', () => {
    const events: AgentEvent[] = [
      permissionEvent('req-1', 'git status'),
      { kind: 'request-resolved', requestId: 'req-1', outcome: 'allowed' },
      { kind: 'tool-use', toolUseId: 't-1', name: 'Bash', summary: 'git status' },
      permissionEvent('req-2', 'git diff'),
      { kind: 'request-resolved', requestId: 'req-2', outcome: 'allowed-auto' },
      { kind: 'tool-use', toolUseId: 't-2', name: 'Bash', summary: 'git diff' },
      permissionEvent('req-3', 'npm install'),
      { kind: 'request-resolved', requestId: 'req-3', outcome: 'allowed-user' },
    ]

    const blocks = toBlocks(events)
    const kept = blocks.flatMap((b) =>
      b.kind === 'event' && b.event.kind === 'permission-request' ? [b.event.requestId] : [],
    )
    // req-1 matched t-1 and folded into the tool group, req-2 was auto-allowed, and req-3 has no tool call so it stays standalone.
    expect(kept).toEqual(['req-3'])
    // Consecutive tool calls t-1 and t-2 stay in one tool group without being split by req-1.
    const toolGroups = blocks.filter((b) => b.kind === 'tools')
    expect(toolGroups).toHaveLength(1)
    expect(toolGroups[0]!.tools.map((t) => t.toolUseId)).toEqual(['t-1', 't-2'])
    expect(matchedApprovalsOf(events).get('t-1')?.event.requestId).toBe('req-1')
  })

  it('expands a resolved approval row to show the tool, full command, copy button, reason and outcome with pattern', () => {
    const longCommand = 'pnpm --filter @ramu/web test -- ' + 'segment/'.repeat(20) + 'end.test.ts'
    const event: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-open',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: `Command writes outside the sandbox\n${longCommand}`,
      approvalCommand: longCommand,
      approvalFullAccess: { reason: 'Runs a destructive step' },
    }
    // Collapsed by default with an accessible toggle button.
    const collapsed = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event,
        sessionId: 's-1',
        pending: false,
        outcome: 'allowed-project',
        pattern: 'Bash(pnpm --filter @ramu/web test:*)',
      }),
    )
    expect(collapsed).toContain('aria-expanded="false"')
    expect(collapsed).not.toContain('Command writes outside the sandbox')

    // Expanded via OpenRows shows full unclipped command, copy button, reason, Full access reason, tool name and saved pattern.
    const expanded = renderToStaticMarkup(
      createElement(
        OpenRows.Provider,
        { value: new OpenMemory([['approval:req-open', true]]) },
        createElement(PermissionRequestCard, {
          event,
          sessionId: 's-1',
          pending: false,
          outcome: 'allowed-project',
          pattern: 'Bash(pnpm --filter @ramu/web test:*)',
        }),
      ),
    )
    expect(expanded).toContain('aria-expanded="true"')
    expect(expanded).toContain(longCommand)
    expect(expanded).toContain('Copy command')
    expect(expanded).toContain('Command writes outside the sandbox')
    expect(expanded).toContain('Full access still asks: {0}.')
    expect(expanded).toContain('Allowed for this repository')
    expect(expanded).toContain('Bash(pnpm --filter @ramu/web test:*)')
    expect(expanded).toContain('Bash')
  })

  it('preserves pending and denied permission requests in chat blocks', () => {
    const events: AgentEvent[] = [
      permissionEvent('req-pending', 'rm -rf dist'),
      permissionEvent('req-denied', 'drop table users'),
      { kind: 'request-resolved', requestId: 'req-denied', outcome: 'denied' },
    ]

    const blocks = toBlocks(events)
    const permissions = blocks.flatMap((b) =>
      b.kind === 'event' && b.event.kind === 'permission-request' ? [b.event] : [],
    )
    expect(permissions.map((p) => p.requestId)).toEqual(['req-pending', 'req-denied'])
  })

  it('an approved request is one quiet Allowed line, as on the phone, and a pending or denied one shows its prompt or outcome', () => {
    const event = permissionEvent('req-1', 'git status')

    const approvedMarkup = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event,
        sessionId: 's-1',
        pending: false,
        outcome: 'allowed',
      }),
    )
    expect(rowText(approvedMarkup)).toContain('Allowed · git status')
    expect(approvedMarkup).not.toContain('Allow once')
    // An approval saved for the project says so and can be forgotten.
    const savedMarkup = renderToStaticMarkup(
      createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: false, outcome: 'allowed-project' }),
    )
    expect(rowText(savedMarkup)).toContain('Allowed for this repository · git status')
    expect(savedMarkup).toContain('Forget')

    const pendingMarkup = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event,
        sessionId: 's-1',
        pending: true,
        outcome: undefined,
      }),
    )
    expect(pendingMarkup).toContain('Allow once')
    expect(pendingMarkup).toContain('Deny')
    // A request that can be remembered offers the thread-long allow; sensitive data never does.
    const keyed = { ...event, approvalKey: 'k' }
    const card = (extra: Partial<typeof event>) =>
      renderToStaticMarkup(
        createElement(PermissionRequestCard, {
          event: { ...keyed, ...extra },
          sessionId: 's-1',
          pending: true,
          outcome: undefined,
        }),
      )
    expect(card({})).toContain('Always in this thread')
    expect(
      card({
        outward: {
          destination: 'Slack',
          destinationKey: 'slack:x',
          recipients: [],
          content: 'token',
          kind: 'message',
          sensitive: [{ kind: 'api-key', label: 'API key' }],
          flags: [],
        } as never,
      }),
    ).not.toContain('Always in this thread')
    expect(
      renderToStaticMarkup(
        createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: true, outcome: undefined }),
      ),
    ).not.toContain('Always in this thread')
    // Allowed for the rest of the thread says so once answered.
    expect(
      rowText(
        renderToStaticMarkup(
          createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: false, outcome: 'allowed-thread' }),
        ),
      ),
    ).toContain('Allowed in this thread · git status')

    // A new project's card names where its folder goes and offers to change it before creating.
    const projectMarkup = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event: { ...event, projectLocation: { name: 'shop', parent: '/home/ana/Projects' } },
        sessionId: 's-1',
        pending: true,
        outcome: undefined,
      }),
    )
    expect(projectMarkup).toContain('/home/ana/Projects')
    expect(projectMarkup).toContain('Change…')
    expect(projectMarkup).toContain('Create repository')
    expect(projectMarkup).toContain('Not now')
    expect(projectMarkup).not.toContain('Allow once')

    // A host the agent named that is not linked: the card links it rather than allowing blindly.
    const linkMarkup = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event: { ...event, hostLink: { name: 'Studio' } },
        sessionId: 's-1',
        pending: true,
        outcome: undefined,
      }),
    )
    // It names the direction that is missing, and the other one is offered but not chosen.
    expect(linkMarkup).toContain('Let agents on {0} start threads on {1}?')
    expect(linkMarkup).toContain('Also let agents on {0} start threads on {1}')
    expect(linkMarkup).toContain('aria-checked="false"')
    expect(linkMarkup).toContain('Not now')
    expect(linkMarkup).not.toContain('Allow once')

    const deniedMarkup = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event,
        sessionId: 's-1',
        pending: false,
        outcome: 'denied',
      }),
    )
    expect(rowText(deniedMarkup)).toContain('Denied · git status')
    expect(deniedMarkup).not.toContain('>Allow<')
  })

  it('asks to start a thread in plain words, with its facts as chips and the prompt behind Show details', () => {
    const event: Extract<AgentEvent, { kind: 'permission-request' }> = {
      kind: 'permission-request',
      requestId: 'req-thread',
      toolName: 'starting a thread in ramu',
      title: 'Allow starting a thread in ramu?',
      detail: 'Add thread_board tool · ramu · new worktree\n**Who may read what:**',
      approvalOnceOnly: true,
      brief: threadStartBrief(
        [
          {
            prompt: 'Agents can archive threads they started.\n\n**Who may read what:**\n- Its own threads',
            title: 'Add thread_board tool for agents',
            project: 'ramu',
            checkout: 'worktree',
          },
        ],
        { model: 'Opus 5.5', effort: 'high', access: 'auto' },
      ),
    }
    const markup = renderToStaticMarkup(
      createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: true, outcome: undefined }),
    )
    expect(markup).toContain('Start a thread in {0}?')
    expect(markup).toContain('Add thread_board tool for agents')
    for (const chip of ['ramu', 'Separate worktree', 'Opus 5.5 · high', 'Auto']) expect(markup).toContain(chip)
    expect(markup).toContain('Agents can archive threads they started.')
    // The full prompt waits behind Show details, and the noisy once-only note is only the Allow button's tooltip.
    expect(markup).toContain('Show details')
    expect(markup).not.toContain('Who may read what')
    expect(markup).not.toContain('<p class="m-0 text-caption text-muted-foreground">Applies to this request only.</p>')

    const done = renderToStaticMarkup(
      createElement(PermissionRequestCard, { event, sessionId: 's-1', pending: false, outcome: 'allowed' }),
    )
    expect(rowText(done)).toContain('Allowed · Start a thread in {0}: Add thread_board tool for agents')
  })
})

describe('PermissionRequestCard in Needs you', () => {
  it('shows an approval in Needs you in full: the exact command, where it runs, and why', () => {
    const command = 'pnpm --filter server db:migrate --env staging\n' + 'echo step\n'.repeat(12)
    const html = renderToStaticMarkup(
      createElement(PermissionRequestCard, {
        event: {
          kind: 'permission-request',
          requestId: 'r1',
          toolName: 'Bash',
          title: 'Bash',
          detail: `${command}\nApplies the new columns before the tests run.`,
          approvalCommand: command,
          cwd: '/Users/me/code/shop',
        },
        sessionId: 's1',
        pending: true,
        outcome: undefined,
        elsewhere: true,
        place: 'MacBook',
        keys: { allow: 'a', always: null, deny: 'd' },
      }),
    )
    expect(html).toContain('pnpm --filter server db:migrate --env staging')
    // The command box scrolls rather than clipping a long command.
    expect(html).toMatch(/<pre[^>]*overflow-(?:y-)?auto[^>]*>[^<]*echo step/)
    const where = html.match(/<p[^>]*data-approval-where[^>]*>(.*?)<\/p>/)?.[1]?.replace(/<[^>]+>/g, '')
    expect(where).toBe('MacBook·/Users/me/code/shop')
    expect(html).toContain('Applies the new columns before the tests run.')
    expect([...html.matchAll(/<kbd[^>]*>([^<]*)<\/kbd>/g)].map((match) => match[1])).toEqual(['A', 'D'])
  })

  it('offers Always in this thread in Needs you only where the host allows it', () => {
    const card = (extra: Record<string, unknown>) =>
      renderToStaticMarkup(
        createElement(PermissionRequestCard, {
          event: {
            kind: 'permission-request',
            requestId: 'r',
            toolName: 'Bash',
            title: 'Bash',
            detail: 'cat .env',
            ...extra,
          },
          sessionId: 's1',
          pending: true,
          outcome: undefined,
          elsewhere: true,
          place: 'MacBook',
          keys: { allow: 'a', always: null, deny: 'd' },
        }),
      )
    expect(card({ approvalOnceOnly: true })).not.toContain('Always in this thread')
    expect(card({ approvalKey: 'Bash:cat .env' })).toContain('Always in this thread')
  })
})
