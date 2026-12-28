import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { taskPullRequestOf } from '@ramu/shared/pullRequestState'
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
  formatLocale: () => 'en',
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
const words = (button: React.ComponentProps<'button'>) => plain(renderToStaticMarkup(button.children))
const pressable = (text: string) => state.buttons.find((button) => words(button).includes(text))!
/** The card as it is read, without its markup. */
const plain = (markup: string) => markup.replace(/<[^>]+>/g, '')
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
  const button = pressable('Run build')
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
it('says each fact as an icon and its value, named for those who listen, with no column of labels', () => {
  const card = (props: Partial<React.ComponentProps<typeof ThreadHoverCard>>) =>
    renderToStaticMarkup(
      createElement(ThreadHoverCard, {
        task: {
          ...task,
          inputSummary: undefined,
          providers: ['claude-code'],
          turnStartedAt: Date.now() - 136 * 60_000,
        },
        status: threadStatus({ ...task, inputSummary: undefined }, false),
        hostName: 'Studio',
        sharedWorkspace: false,
        offline: false,
        ...props,
      }),
    )
  state.bindings = [{ repoId: 'r1', repoName: 'garden', cwd: '/code/garden', taskBranch: 'main', setupState: 'ready' }]
  const markup = card({ projectName: 'garden', projectIcon: { id: 'project', name: 'garden' } })
  expect(markup).not.toMatch(/<d[lt]/)
  expect(plain(markup)).toContain('Status: Working · 2h 16m')
  expect(markup).toContain('data-project-icon="project"')
  expect(markup).toContain('title="garden\nmain\nStudio"')
  // Nothing here opens anything, so no row has the arrow; one agent is what every thread has.
  expect(markup).not.toContain('data-opens')
  expect(plain(markup)).not.toContain('Agents')
  // A thread outside any project has no such row.
  expect(plain(card({}))).not.toContain('Repository')
})

it('has Pin at its title only where the thread can be pinned, and puts the card away for what it opens', () => {
  const onPin = vi.fn()
  const onAct = vi.fn()
  const card = (props: Partial<React.ComponentProps<typeof ThreadHoverCard>>) =>
    renderToStaticMarkup(
      createElement(ThreadHoverCard, { task, status: null, sharedWorkspace: false, offline: false, ...props }),
    )
  card({ onPin, onAct })
  const press = (label: string) =>
    state.buttons.find((button) => button['aria-label'] === label)!.onClick!({
      stopPropagation() {},
    } as React.MouseEvent<HTMLButtonElement>)
  press('Pin thread')
  expect(onPin).toHaveBeenCalledOnce()
  expect(onAct).toHaveBeenCalledOnce()
  expect(card({})).not.toContain('Pin thread')
})

it('keeps the pull request to one line and bounds worst-case fact values', () => {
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
  const card = () =>
    renderToStaticMarkup(
      createElement(ThreadHoverCard, {
        projectName: 'organization',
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
  const markup = card()
  expect(markup).toContain(`title="#94 ${prTitle}\nWaiting on review"`)
  expect(markup).toContain(`<span class="min-w-0 truncate flex-1">${prTitle}</span>`)
  // It waits on someone else, so the mark says it and the words are for those who listen.
  expect(markup).toContain('<span class="sr-only">Waiting on review: </span>')
  // What it runs on is one line; the agents before it are not listed.
  expect(plain(markup)).toContain('Model: Antigravity')
  expect(plain(markup)).not.toContain('Codex')
  // Several repositories are counted, so the card keeps its height; each and its branch are named on hover.
  expect(plain(markup)).toContain('organization·2 repositories')
  expect(markup).toContain(`title="organization\n${repoA}: ${branch}\n`)
  // A long branch is cut in its middle.
  state.bindings = state.bindings.slice(0, 1)
  expect(card()).toContain(`>${branch.slice(-12)}</span>`)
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

it('sums up many pull requests on one line, over the three that matter now', () => {
  const link = (number: number, stage: 'merged' | 'checks-failing' | 'checks-pending') => ({
    repoId: 'r1',
    number,
    title: `Change ${number}`,
    url: `https://example.com/pr/${number}`,
    state: stage === 'merged' ? ('merged' as const) : ('open' as const),
    draft: false,
    stage,
  })
  const pullRequest = taskPullRequestOf([
    ...[1, 2, 3].map((number) => link(number, 'merged')),
    ...[4, 5].map((number) => link(number, 'checks-failing')),
    ...[6, 7].map((number) => link(number, 'checks-pending')),
  ])
  const card = (onPullRequests?: () => void) =>
    renderToStaticMarkup(
      createElement(ThreadHoverCard, {
        task: { ...task, inputSummary: undefined, pullRequest },
        status: threadStatus(task, false),
        sharedWorkspace: false,
        offline: false,
        onPullRequests,
      }),
    )
  const onAll = vi.fn()
  const markup = card(onAll)
  expect(markup).toContain('title="2 failed · 2 checks running · 3 merged"')
  expect([...markup.matchAll(/>(Change \d)</g)].map((match) => match[1])).toEqual(['Change 5', 'Change 4', 'Change 7'])
  expect(markup).not.toContain('Shown on the row')
  const more = pressable('1 more open')
  more.onClick!({ stopPropagation() {} } as React.MouseEvent<HTMLButtonElement>)
  expect(onAll).toHaveBeenCalledOnce()
  // Where the list cannot be opened, the line is only words.
  state.buttons = []
  expect(card()).toContain('1 more open')
  expect(state.buttons.some((button) => words(button) === '1 more open')).toBe(false)
})

it('says who started a thread, except in the list of the project that did', () => {
  const card = (listed: boolean) =>
    renderToStaticMarkup(
      createElement(ThreadHoverCard, {
        task: { ...task, inputSummary: undefined, startedFrom: { groupId: 'g', taskId: 'c', title: 'Garden' } },
        status: threadStatus(task, false),
        sharedWorkspace: false,
        offline: false,
        listedUnderOrigin: () => listed,
      }),
    )
  expect(card(false)).toContain('Started by the agent in Garden')
  expect(card(true)).not.toContain('Garden')
})

it('shows the folder only for a worktree', () => {
  state.bindings = [{ repoId: 'r1', repoName: 'garden', cwd: '/code/garden', taskBranch: 'main', setupState: 'ready' }]
  const here = render({ ...task, inputSummary: undefined })
  expect(here).not.toContain('Worktree')
  expect(here).not.toContain('/code/garden')
  expect(render({ ...task, inputSummary: undefined, mode: 'worktree' })).toContain('/code/garden')
})
