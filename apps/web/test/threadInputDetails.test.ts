import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
const state = vi.hoisted(() => ({
  host: 'host-a',
  queries: [] as { queryKey: unknown[]; enabled: boolean }[],
  bindings: [] as Record<string, unknown>[],
  openTask: vi.fn(),
  openView: vi.fn(),
  buttons: [] as React.ComponentProps<'button'>[],
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, params: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key) => String(params[key] ?? key)),
}))
vi.mock('../src/components/ui/hover-card', () => ({
  HoverCardContent: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: state.host }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspaceActions: () => ({ openTask: state.openTask, openView: state.openView }),
}))
vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: React.ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))
vi.mock('@/components/project-icon', () => ({
  ProjectIcon: ({ project }: { project: { id: string } }) =>
    createElement('i', { 'aria-hidden': true, 'data-project-icon': project.id }),
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...args: unknown[]) => args, cachedDataOn: () => undefined }))
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: () => () => {
    throw new Error('read-only card must not mutate')
  },
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { queryKey: unknown[]; enabled: boolean }) => {
    state.queries.push(options)
    return { data: state.bindings, isPending: false, isError: false }
  },
  useQueries: () => [],
}))
import { ThreadHoverCard } from '../src/sidebar/projects/ThreadHoverCard'
const task: Task = {
  id: 'thread',
  projectId: 'project',
  title: 'Fix build',
  mode: 'current',
  workspaceId: null,
  status: 'running',
  createdAt: 1,
  pinnedAt: null,
  lastActiveAt: 1,
  inputSummary: {
    count: 4,
    approvals: 1,
    connectors: 0,
    requests: [
      {
        sessionId: 'main',
        requestId: 'forwarded',
        kind: 'approval',
        title: 'Run build',
        source: { sessionId: 'child', agentId: 'helper', name: 'Builder', requestId: 'native' },
      },
    ],
  },
}
const render = (value = task, offline = false) =>
  renderToStaticMarkup(
    createElement(ThreadHoverCard, {
      task: value,
      status: threadStatus(value, false),
      sharedWorkspace: false,
      offline,
    }),
  )
beforeEach(() => {
  state.queries = []
  state.bindings = []
  state.host = 'host-a'
  state.buttons = []
  state.openTask.mockClear()
  state.openView.mockClear()
})
it('opens the exact forwarded request through the displayed host workspace without answering it', () => {
  render()
  const button = state.buttons.find((button) => String(button.children).includes('Run build'))!
  button.onClick!({ stopPropagation() {} } as React.MouseEvent<HTMLButtonElement>)
  expect(state.openTask).toHaveBeenCalledWith('thread')
  expect(state.openView).toHaveBeenCalledWith('thread', {
    kind: 'agent',
    sessionId: 'main',
    focusRequestId: 'forwarded',
  })
})
it('shows approval, bounded request context and helper origin in the existing thread card', () => {
  const markup = render()
  expect(markup).toContain('Approval needed')
  expect(markup).not.toContain('4 input requests')
  expect(markup).toContain('Run build')
  expect(markup).toContain('From Builder')
  expect(state.queries[0]!.queryKey).toContain('host-a')
  expect(state.queries[0]!.enabled).toBe(true)
})
it('opens the goal-owning session from the card, and stays plain text for hosts that omit it', () => {
  const goalState = { status: 'active' as const, objective: 'Fix build', sessionId: 'main' }
  render({ ...task, inputSummary: undefined, goalState })
  const button = state.buttons.find((button) => (button as { title?: string }).title === 'Fix build')!
  button.onClick!({ stopPropagation() {} } as React.MouseEvent<HTMLButtonElement>)
  expect(state.openTask).toHaveBeenCalledWith('thread')
  expect(state.openView).toHaveBeenCalledWith('thread', { kind: 'agent', sessionId: 'main' })
  state.buttons = []
  render({ ...task, inputSummary: undefined, goalState: { ...goalState, sessionId: undefined } })
  expect(state.buttons.some((button) => (button as { title?: string }).title === 'Fix build')).toBe(false)
})
it('says why a goal stopped only while it is stopped, and never what an old usage limit left behind', () => {
  const left = 'Waiting for provider availability after a usage limit. Ramu will resume automatically.'
  const idle = { ...task, status: 'idle' as const, inputSummary: undefined }
  const blocked = { status: 'blocked' as const, objective: 'Fix build', reason: 'Needs the signing key' }
  expect(render({ ...idle, goalState: blocked })).toContain('Needs the signing key')
  expect(render({ ...idle, status: 'running', goalState: blocked })).not.toContain('Needs the signing key')
  expect(render({ ...idle, goalState: { ...blocked, reason: left } })).not.toContain('Waiting for provider')
  const paused = { status: 'paused' as const, pausedBy: 'user' as const, objective: 'Fix build', reason: left }
  const working = render({ ...idle, status: 'running', goalState: paused })
  expect(working).toContain('Goal paused')
  expect(working).not.toContain('Waiting for provider')
})
it('keeps offline details qualified and cannot fetch another host branch or invent old-host request context', () => {
  state.host = 'host-b'
  const markup = render(task, true)
  expect(markup).toContain('Offline · last-known activity')
  expect(state.queries[0]!.queryKey).toContain('host-b')
  expect(state.queries[0]!.enabled).toBe(false)
  const legacy = render({ ...task, status: 'needs-input', inputSummary: undefined })
  expect(legacy).toContain('Waiting on you')
  expect(legacy).not.toContain('Run build')
  expect(legacy).not.toContain('Approval needed')
})
it('lists what the row leaves out as named facts, each label beside its value', () => {
  const markup = renderToStaticMarkup(
    createElement(ThreadHoverCard, {
      task: { ...task, inputSummary: undefined, providers: ['claude-code'] },
      status: threadStatus(task, false),
      hostName: 'Studio',
      sharedWorkspace: false,
      offline: true,
    }),
  )
  expect(markup).toMatch(
    /<dt[^>]*title="Host"[^>]*>Host<\/dt><dd[^>]*><span[^>]*title="Studio"[^>]*>Studio<\/span><\/dd>/,
  )
  expect(markup).toMatch(
    /<dt[^>]*>Where<\/dt><dd[^>]*><span[^>]*title="Current checkout"[^>]*>Current checkout<\/span><\/dd>/,
  )
  expect(markup).toMatch(/<dt[^>]*>Branch<\/dt><dd[^>]*>Branch unavailable while offline<\/dd>/)
  expect(markup).toMatch(/<dt[^>]*>Agents<\/dt>/)
})

it('names the project first, with its icon, and leaves the row out for a thread outside any project', () => {
  const name = 'an-extremely-long-project-name-that-cannot-fit-on-one-line-of-the-card'
  const card = (project: { projectName?: string; projectIcon?: { id: string; name: string } }) =>
    renderToStaticMarkup(
      createElement(ThreadHoverCard, {
        task: { ...task, inputSummary: undefined, providers: ['claude-code'] },
        status: threadStatus(task, false),
        ...project,
        hostName: 'Studio',
        sharedWorkspace: false,
        offline: true,
      }),
    )
  const markup = card({ projectName: name, projectIcon: { id: 'project', name } })
  expect(markup).toMatch(
    new RegExp(
      `<dl[^>]*><dt[^>]*>Repository</dt><dd[^>]*><span[^>]*title="${name}"[^>]*><i[^>]*data-project-icon="project"[^>]*></i><span[^>]*truncate[^>]*>${name}</span></span></dd><dt[^>]*>Agents</dt>`,
    ),
  )
  expect(card({})).not.toContain('>Repository</dt>')
})

it('stacks the pull request stage chip under the title and bounds worst-case fact values', () => {
  const prTitle = 'feat(retention): user data retention policy with_an_extremely_long_unbreakable_identifier_segment'
  const branch = 'feat/user-data-retention-policy-with-long-branch-name'
  const repoA = 'organization-monorepo-super-long-backend-service-name'
  state.bindings = [
    {
      repoId: 'r1',
      repoName: repoA,
      cwd: '/Users/safar/worktrees/organization-monorepo-super-long-backend-service-name',
      taskBranch: branch,
      setupState: 'ready',
    },
    {
      repoId: 'r2',
      repoName: 'bop-spec-frontend',
      cwd: '/Users/safar/worktrees/bop-spec-frontend',
      taskBranch: 'main',
      setupState: 'ready',
    },
  ]
  const markup = renderToStaticMarkup(
    createElement(ThreadHoverCard, {
      task: {
        ...task,
        mode: 'worktree',
        inputSummary: undefined,
        providers: ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'],
        pullRequest: {
          repoId: 'r1',
          number: 94,
          title: prTitle,
          url: 'https://example.com/pr/94',
          state: 'open',
          draft: false,
          stage: 'review-required',
        },
      },
      status: threadStatus(task, false),
      hostName: 'Ahmads-very-long-mac-mini-m4-hostname-on-tailscale',
      workspaceName: 'Review #94: feat(retention): user data retention policy',
      sharedWorkspace: false,
      offline: false,
    }),
  )
  // Pull request stacks the chip under the title (flex-col), never squeezing the title beside ml-auto flex-none.
  expect(markup).toContain('flex min-w-0 flex-col items-start gap-1')
  expect(markup).not.toContain('ml-auto flex-none')
  expect(markup).toContain(`title="#94 ${prTitle}"`)
  expect(markup).toContain('line-clamp-2 min-w-0 max-w-full break-words')
  expect(markup).toContain('Waiting on review')
  // Long repository label is bounded so the value column keeps its width.
  expect(markup).toContain(`max-w-[108px] truncate text-muted-foreground" title="${repoA}"`)
  // Many agents wrap and clamp with full text on hover.
  expect(markup).toContain('Claude, Codex, OpenCode, Grok Build, Antigravity')
  // Long branch middle-truncates (prefix + 12-char tail) with full title on hover.
  expect(markup).toContain(`title="${branch}"`)
  expect(markup).toContain(`>${branch.slice(-12)}</span>`)
})

it('shows review stages on ThreadHoverCard for review threads instead of Waiting on review', () => {
  for (const [reviewStage, label] of [
    ['reviewing', 'Reviewing'],
    ['review-sent', 'Review sent'],
    ['approved', 'Approved'],
    ['changes-requested', 'Changes requested'],
    ['updated-since-review', 'Updated since your review'],
  ] as const) {
    const markup = renderToStaticMarkup(
      ThreadHoverCard({
        task: {
          ...task,
          inputSummary: undefined,
          pullRequest: {
            repoId: 'r1',
            number: 119,
            title: 'feat(retention): user data retention policy',
            url: 'https://example.com/pr/119',
            state: 'open',
            draft: false,
            stage: 'review-required',
            role: 'reviewer',
            reviewStage,
            waiting: { approvals: 1, from: ['bob'], codeOwner: false, conversations: 0, changesBy: [], queue: false },
          },
        },
        status: threadStatus(task, false),
        hostName: 'mac-mini',
        workspaceName: 'Review PR 119',
        sharedWorkspace: false,
        offline: false,
      }),
    )
    expect(markup).toContain(label)
    expect(markup).not.toContain('Waiting on review')
    expect(markup).not.toContain('@bob')
  }
})
