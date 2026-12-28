import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { TaskPullRequest } from '@ramu/shared/types'
import type { WorkSplit, WorkSplitPart } from '@ramu/shared/workCards'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { SplitCardView, SuggestedCardView } from '../src/ramu/SplitCard'
import { OpenRows } from '../src/views/agent/lib/openRows'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn() }))
vi.mock('../src/i18n', async () => {
  const { translate } = await import('@ramu/shared/i18n')
  return {
    useLanguage() {},
    t: (text: string, values?: import('@ramu/shared/i18n').TranslationValues) => translate('en', text, values),
  }
})
const live = vi.hoisted(() => ({ tasks: {} as Record<string, unknown> }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [], projects: [], openTask: vi.fn(), task: () => undefined }),
  useWorkspaceTask: (_host: string, taskId: string) => live.tasks[taskId],
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', isLocal: true, status: 'connected', invoke: vi.fn() }),
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/settings/accountNames', () => ({
  useAccountLabel: () => (_provider: string, accountId?: string) => (accountId === 'work' ? 'Work' : 'Personal'),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({ Menu: () => null }))

const part = (extra: Partial<WorkSplitPart> & Pick<WorkSplitPart, 'id' | 'job'>): WorkSplitPart => ({
  prompt: `Do ${extra.id}`,
  project: { id: extra.id, name: extra.id },
  host: null,
  needs: [],
  state: 'proposed',
  taskId: null,
  sessionId: null,
  branch: null,
  pullRequest: null,
  match: null,
  error: null,
  goal: null,
  access: null,
  model: null,
  effort: null,
  ...extra,
})

const split = (extra: Partial<WorkSplit> = {}): WorkSplit => ({
  id: 'split-1',
  request: 'Show the delivery ETA on the order page, web and app, open PRs',
  state: 'proposed',
  parts: [
    part({ id: 'api', job: 'Add deliveryEta to orders' }),
    part({ id: 'web', job: 'Show the ETA on the order page', needs: ['api'] }),
    part({ id: 'mobile', job: 'Show the ETA in the app', needs: ['api'] }),
  ],
  conflicts: [],
  clean: [],
  mergeOrder: null,
  withdrawn: null,
  ...extra,
})

const render = (value: WorkSplit, readOnly = false) =>
  renderToStaticMarkup(createElement(SplitCardView, { split: value, busy: false, readOnly, onAct: async () => true }))

/** The same with each part's details opened. */
const opened = (value: WorkSplit) =>
  renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: new OpenMemory(value.parts.map((each) => [`split:${value.id}:${each.id}`, true] as [string, boolean])) },
      createElement(SplitCardView, { split: value, busy: false, readOnly: false, onAct: async () => true }),
    ),
  )

const pull = (number: number, name: string): TaskPullRequest => ({
  repoId: name,
  number,
  title: `PR ${number}`,
  url: `https://forge.test/${name}/pull/${number}`,
  state: 'open',
  draft: false,
  stage: 'review-required',
})

it('lists every part with its project and what it needs, with Start all and Edit before anything runs', () => {
  const html = render(split())
  expect(html).toContain('Show the delivery ETA on the order page, web and app, open PRs')
  expect(html).toContain('Add deliveryEta to orders')
  expect(html.match(/After Add deliveryEta to orders/g)).toHaveLength(2)
  // The card says once that nothing has started, and names a project per part only where they differ.
  expect(html.match(/Not started/g)).toHaveLength(1)
  const shared = render(
    split({ parts: split().parts.map((each) => ({ ...each, project: { id: 'r', name: 'ramu' } })) }),
  )
  expect(shared.match(/ramu/g)).toHaveLength(1)
  expect(html).toContain('Start all')
  expect(html.match(/>Edit</g)).toHaveLength(3)
  expect(html).not.toContain('disabled=""')
})

it('is a card while it waits to be started, and rows once it runs or for a viewer who cannot start it', () => {
  expect(render(split()).match(/data-asks/g)).toHaveLength(1)
  expect(render(split(), true)).not.toContain('data-asks')
  expect(render(split({ state: 'running' }))).not.toContain('data-asks')
})

it('offers Open, Start anyway and Wait for it for a part that changes a running thread’s files, and holds Start all until chosen', () => {
  const html = render(
    split({
      parts: [
        part({
          id: 'api',
          job: 'Add deliveryEta',
          match: { taskId: 't9', job: 'Add deliveryEta to orders', files: ['src/orders.ts', 'openapi.yaml'] },
        }),
        part({ id: 'web', job: 'Show the ETA', needs: ['api'] }),
      ],
    }),
  )
  expect(html).toContain('Changes the same files as &quot;Add deliveryEta to orders&quot;:')
  expect(html).toContain('src/orders.ts, openapi.yaml')
  expect(html).toContain('>Open<')
  expect(html).toContain('>Start anyway<')
  expect(html).toContain('>Wait for it<')
  expect(html).not.toContain('>Reply<')
  expect(html).toContain('Choose Start anyway or Wait for it first.')
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Start all/)
})

it('shows a one-part card’s thread once, with Start beside Edit instead of Start all', () => {
  const html = render(split({ parts: [part({ id: 'api', job: 'Add deliveryEta to orders' })] }))
  expect(html.match(/>Add deliveryEta to orders</g)).toHaveLength(1)
  expect(html.match(/>Not started</g)).toHaveLength(1)
  expect(html).not.toContain('<li')
  expect(html).toContain('>Start<')
  expect(html).not.toContain('Start all')
  expect(html).toMatch(/>Edit<.*>Start</)
})

it('lets Start anyway or Wait for it settle a one-part card that overlaps a running thread', () => {
  const html = render(
    split({
      parts: [
        part({
          id: 'api',
          job: 'Add deliveryEta',
          match: { taskId: 't9', job: 'Add deliveryEta to orders', files: ['src/orders.ts'] },
        }),
      ],
    }),
  )
  expect(html).toContain('Changes the same files as &quot;Add deliveryEta to orders&quot;:')
  expect(html).toMatch(/>Edit<.*>Open<.*>Start anyway<.*>Wait for it</)
  expect(html).not.toContain('Start all')
  expect(html).not.toContain('>Start<')
  expect(html).not.toContain('Choose Start anyway or Wait for it first.')
  expect(html).not.toContain('disabled=""')
})

it('stops a running one-part card from its own row', () => {
  const html = render(
    split({ state: 'running', parts: [part({ id: 'api', job: 'API', state: 'running', taskId: 't1' })] }),
  )
  expect(html).toContain('>Stop<')
  expect(html).not.toContain('Stop all')
})

it('shows each part’s state while running, a conflict between parallel parts, and Stop all', () => {
  const html = render(
    split({
      state: 'running',
      parts: [
        part({ id: 'api', job: 'API', state: 'checkpoint', taskId: 't1', branch: 'ramu/add-eta' }),
        part({ id: 'web', job: 'Header', state: 'running', taskId: 't2', needs: ['api'] }),
        part({ id: 'footer', job: 'Footer', state: 'running', taskId: 't3', needs: ['api'] }),
        part({ id: 'mobile', job: 'App', state: 'waiting', needs: ['api'] }),
      ],
      conflicts: [{ parts: ['web', 'footer'], project: 'web', files: ['src/order-page.tsx'], choice: null }],
    }),
  )
  // The same words as the thread rows: Done once pushed with passing checks, Running, and Waiting for its needs.
  expect(html).toContain('title="API · Pushed, checks passed"')
  expect(html).toContain('>Done<')
  expect(html.match(/>Running</g)).toHaveLength(2)
  // Where it runs is behind the row once it has started.
  expect(html).not.toContain('ramu/add-eta')
  expect(html).toContain('>Waiting<')
  expect(html).toContain('Header and Footer conflict in web: src/order-page.tsx')
  expect(html).toContain('Rebase on the other')
  expect(html).toContain('Keep both as separate pull requests')
  expect(html).toContain('Stop all')
  expect(html).not.toContain('Start all')
  expect(html).not.toContain('>Edit<')
})

it('ends with the pull requests in their merge order', () => {
  const html = render(
    split({
      state: 'done',
      parts: [
        part({ id: 'web', job: 'Web', state: 'finished', taskId: 't2', needs: ['api'], pullRequest: pull(2, 'web') }),
        part({ id: 'api', job: 'API', state: 'checkpoint', taskId: 't1', pullRequest: pull(1, 'api') }),
        part({
          id: 'mobile',
          job: 'App',
          state: 'finished',
          taskId: 't3',
          needs: ['api'],
          pullRequest: pull(3, 'mobile'),
        }),
      ],
      clean: ['web'],
      mergeOrder: ['api', 'web', 'mobile'],
    }),
  )
  expect(html).toContain('Merge in this order')
  const order = html.slice(html.indexOf('Merge in this order'))
  expect(order.indexOf('api #1')).toBeLessThan(order.indexOf('web #2'))
  expect(order.indexOf('web #2')).toBeLessThan(order.indexOf('mobile #3'))
  expect(html).toContain('Parallel parts in web merge without conflicts')
  expect(html).not.toContain('Stop all')
})

it('shows a card its agent withdrew with the reason and no actions', () => {
  const html = render(
    split({
      state: 'stopped',
      withdrawn: 'The person asked for one thread instead',
      parts: [part({ id: 'api', job: 'API', state: 'stopped' })],
    }),
  )
  expect(html).toContain('>Withdrawn<')
  expect(html).toContain('The person asked for one thread instead')
  expect(html).not.toContain('>Edit<')
  expect(html).not.toContain('>Start<')
})

it('folds a withdrawn card with several parts to its reason', () => {
  const html = render(split({ state: 'stopped', withdrawn: 'Wrong project' }))
  expect(html).toContain('Wrong project')
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('Show the ETA')
  expect(html).not.toContain('Start all')
})

it('marks a part held for the person as Held, with the running thread it may duplicate', () => {
  const html = render(
    split({
      parts: [
        part({
          id: 'api',
          job: 'Add deliveryEta',
          match: { taskId: 't9', job: 'Add deliveryEta to orders', files: [] },
        }),
        part({ id: 'web', job: 'Show the ETA', needs: ['api'] }),
      ],
    }),
  )
  expect(html).toContain('title="Add deliveryEta · A running thread may already do this: Add deliveryEta to orders"')
  expect(html).toContain('>Held<')
})

it('says why a part waits with its place in line, the sidebar’s words, and offers Start now', () => {
  live.tasks.t2 = {
    status: 'idle',
    executionState: 'idle',
    hold: { kind: 'room', why: 'memory', position: 2 },
  }
  live.tasks.t3 = { status: 'failed', executionState: 'failed' }
  const html = render(
    split({
      state: 'running',
      parts: [
        part({ id: 'web', job: 'Header', state: 'running', taskId: 't2' }),
        part({ id: 'api', job: 'API', state: 'failed', taskId: 't3' }),
        part({ id: 'mobile', job: 'App', state: 'running', taskId: null }),
      ],
    }),
  )
  live.tasks = {}
  expect(html).toContain('title="Header · Waiting for memory · 2nd in line"')
  expect(html).toContain('>Waiting for memory<')
  expect(html).toContain('Start now')
  expect(html).toContain('>Failed<')
  expect(html).toContain('>Starting<')
})

it('shows a viewer the card without its actions', () => {
  const html = render(split(), true)
  expect(html).toContain('Add deliveryEta to orders')
  expect(html).not.toContain('Start all')
  expect(html).not.toContain('>Edit<')
})

it('names the linked host a part runs on, opens no thread there from here, and shows the choice on a conflict', () => {
  const html = render(
    split({
      state: 'running',
      parts: [
        part({ id: 'style', job: 'Style', state: 'running', taskId: 'far-1', host: 'phone-host' }),
        part({ id: 'map', job: 'Map', state: 'running', taskId: 'far-2', host: 'phone-host' }),
      ],
      conflicts: [{ parts: ['style', 'map'], project: 'mobile', files: ['app/Order.swift'], choice: 'rebase' }],
    }),
  )
  expect(html).toContain('style on phone-host')
  expect(html).not.toContain('>Open<')
  expect(html).toContain('>Stop<')
  expect(html).toContain('Map rebases on Style')
  expect(html).not.toContain('Rebase on the other')
})

it('shows a part’s goal, and its own model and access where it names them', () => {
  const html = opened(
    split({
      parts: [
        part({
          id: 'api',
          job: 'Add deliveryEta to orders',
          goal: 'The API tests pass',
          access: 'edits',
          model: 'claude-opus-5-6',
          effort: 'high',
          namedLogin: { provider: 'claude-code', accountId: 'work' },
        }),
        part({ id: 'web', job: 'Show the ETA on the order page', needs: ['api'] }),
      ],
    }),
  )
  expect(html).toContain('Goal: The API tests pass')
  expect(html).toContain('Opus 5.6 · High')
  expect(html.match(/data-runs-on/g)).toHaveLength(1)
  expect(html.match(/Login: Work/g)).toHaveLength(1)
  expect(html).toContain('Allow edits')
  // A part with no goal or choice of its own shows neither.
  expect(html.match(/Goal: /g)).toHaveLength(1)
  expect(html.match(/Allow edits/g)).toHaveLength(1)
})

const suggest = (extra: Partial<WorkSplit> = {}, readOnly = false) =>
  renderToStaticMarkup(
    createElement(SuggestedCardView, {
      split: split({
        suggested: true,
        taskId: 'chat',
        parts: [part({ id: 'a', job: 'Speed up search', why: 'It reads the whole index each time' })],
        ...extra,
      }),
      busy: false,
      readOnly,
      onAct: async () => true,
    }),
  )

it('suggests one piece of work as one card with why, Start thread as its main button and a dismissal', () => {
  const html = suggest()
  expect(html.match(/data-asks/g)).toHaveLength(1)
  expect(html).toContain('It reads the whole index each time')
  expect(html).toContain('>Start thread<')
  expect(html).toContain('aria-label="Dismiss Speed up search"')
  expect(html).not.toContain('Start all')
  // It runs in a project this conversation is not in, so it cannot be done here.
  expect(html).not.toContain('Do it here')
  expect(suggest({}, true)).not.toContain('<button class')
})

it('offers Do it here for work that needs no project, and Start all for several', () => {
  const none = { id: 'no-project', name: 'No project' }
  const html = suggest({
    parts: [
      part({ id: 'a', job: 'Compare plans', project: none }),
      part({ id: 'b', job: 'Write the summary', project: none }),
    ],
  })
  expect(html.match(/>Do it here</g)).toHaveLength(2)
  expect(html).toContain('Start all')
  expect(html.match(/data-asks/g)).toHaveLength(1)
})

it('offers Do it here in a project as its host says, and names who works in a busy repository instead', () => {
  const offered = (extra: Partial<WorkSplitPart>) =>
    suggest({ parts: [part({ id: 'a', job: 'Fix a typo', ...extra })] })
  expect(offered({ here: true })).toContain('>Do it here<')
  const busy = offered({ here: false, busyHere: 'Rename orders' })
  expect(busy).not.toContain('Do it here')
  expect(busy).toContain('“Rename orders” is working in this repository')
  expect(busy).toContain('>Start thread<')
  // Work with a goal needs its own thread, though it needs no repository.
  expect(offered({ here: false, project: { id: 'no-project', name: 'No project' } })).not.toContain('Do it here')
})

it('leaves one small line for a suggestion that was started', () => {
  const html = suggest({ parts: [part({ id: 'a', job: 'Speed up search', state: 'running', taskId: 't1' })] })
  expect(html).toContain('data-suggestion-started')
  expect(html).not.toContain('data-asks')
  expect(html).not.toContain('>Start thread<')
})
