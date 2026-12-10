import { createElement, type ReactNode, isValidElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  values: [] as unknown[],
  index: 0,
  effects: [] as (() => unknown)[],
  list: null as unknown,
  invoke: vi.fn(),
  tasks: [] as { id: string; title: string; projectId: string; lastActiveAt: number; status: string }[],
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useId: () => 'suggestions',
  useMemo: (run: () => unknown) => run(),
  useRef: (initial: unknown) => ({ current: state.list ?? initial }),
  useState(initial: unknown) {
    const index = state.index++
    if (!(index in state.values)) state.values[index] = initial
    return [
      state.values[index],
      (next: unknown) => {
        state.values[index] = typeof next === 'function' ? next(state.values[index]) : next
      },
    ]
  },
  useEffect: (run: () => unknown) => state.effects.push(run),
}))
vi.mock('../src/i18n', () => ({ t: (s: string) => s, useLanguage() {} }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: state.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    ui: {},
    repos: { p: [{ id: 'repo', name: 'project' }] },
    tasks: state.tasks,
    workspaces: [],
    task: (id: string) => state.tasks.find((task) => task.id === id),
  }),
}))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: { memory: { enabled: false }, intelligence: { learning: 'off' } } }),
}))
vi.mock('../src/editor/editorBuffers', () => ({ readBuffer() {}, readSelection() {} }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/git/reviews', () => ({ openReview() {} }))
vi.mock('../src/components/desktop-button', () => ({ Button: 'button' }))
vi.mock('../src/components/ui/badge', () => ({ Badge: 'span' }))
import { ComposerSuggestions, useComposerSuggestions, type ComposerHelpers } from '../src/composer/ComposerSuggestions'

beforeEach(() => {
  state.values = []
  state.effects = []
  state.index = 0
  state.list = null
  state.invoke.mockReset()
  state.tasks = [{ id: 'task', title: 'This one', projectId: 'p', lastActiveAt: 9, status: 'idle' }]
})
function RenderSuggestions(value: string, helpers?: ComposerHelpers) {
  state.index = 0
  return useComposerSuggestions(value, value.length, 'task', true, helpers)
}
async function load(value: string, helpers?: ComposerHelpers) {
  RenderSuggestions(value, helpers)
  state.effects.splice(0).forEach((run) => run())
  for (let i = 0; i < 8; i++) await Promise.resolve()
  return RenderSuggestions(value, helpers)
}

it('loads file suggestions without requiring skills and preserves full paths on insertion', async () => {
  const path = `${'long-directory/'.repeat(15)}a file.ts`
  state.invoke.mockImplementation(async (method) => {
    if (method === 'files.all') return [{ repoId: 'repo', path }]
    throw new Error('Skills unavailable')
  })
  const suggestions = await load('@')
  // `@` also asks for the models and skills it can run as helpers; their failure leaves the files listed.
  expect(state.invoke.mock.calls.filter(([method]) => method === 'files.all')).toEqual([['files.all', 'task']])
  expect(suggestions.loadError).toBeNull()
  expect(suggestions.choices).toHaveLength(1)
  expect(suggestions.choose(suggestions.choices[0]!).value).toBe(`@"project/${path}" `)
  const html = renderToStaticMarkup(createElement(ComposerSuggestions, { suggestions, onChoose() {} }))
  expect(html).toContain('>a file.ts</strong>')
  expect(html).toContain(`title="project/${path}"`)
  expect(html).toContain(`project/${path}</span>`)
})

it('loads slash skills without scanning files and keeps long skill text constrained', async () => {
  state.invoke.mockResolvedValue([{ name: 'review', path: '/skill', description: 'Detailed review '.repeat(100) }])
  const suggestions = await load('/review')
  expect(state.invoke).toHaveBeenCalledExactlyOnceWith('skills.list', 'task')
  const html = renderToStaticMarkup(createElement(ComposerSuggestions, { suggestions, onChoose() {} }))
  expect(html).toContain('>/review</strong>')
  expect(html).toContain('Detailed review ')
  expect(html).toContain('block truncate')
})

it('lists only skills after $ and inserts the skill reference', async () => {
  state.invoke.mockResolvedValue([{ name: 'review', path: '/skill', description: 'Review changes' }])
  const suggestions = await load('please $rev')
  expect(state.invoke).toHaveBeenCalledExactlyOnceWith('skills.list', 'task')
  expect(suggestions.visible).toBe(true)
  expect(suggestions.choices.map((choice) => choice.label)).toEqual(['$review'])
  expect(suggestions.choose(suggestions.choices[0]!).value).toBe('please $review ')
})

it('keeps $ as plain text when no skill matches', async () => {
  state.invoke.mockResolvedValue([{ name: 'review', path: '/skill', description: 'Review changes' }])
  expect((await load('costs $5')).visible).toBe(false)
  expect(state.invoke).not.toHaveBeenCalled()
  expect((await load('echo $HOME')).visible).toBe(false)
})

it('shows file loading failures and no stale file choices', async () => {
  state.invoke.mockRejectedValue(new Error('Host disconnected'))
  const suggestions = await load('@')
  expect(suggestions.loadError).toBe('Host disconnected')
  expect(suggestions.loading).toBe(false)
  expect(suggestions.choices).toEqual([])
})

it('scrolls the selected option inside the dropdown without moving ancestor scrollers', () => {
  const suggestions = RenderSuggestions('@')
  const option = { getBoundingClientRect: () => ({ top: 350 }), offsetHeight: 50, scrollIntoView: vi.fn() }
  const list = { getBoundingClientRect: () => ({ top: 100 }), clientTop: 1, clientHeight: 200, scrollTop: 0 }
  state.list = list
  vi.stubGlobal('document', { getElementById: () => option })
  state.effects = []
  ComposerSuggestions({ suggestions, onChoose() {} })
  state.effects.forEach((run) => run())
  expect(list.scrollTop).toBe(99)
  expect(option.scrollIntoView).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

it('keeps focus in the composer when clicking an option and chooses its original index', () => {
  const suggestions = RenderSuggestions('/')
  const onChoose = vi.fn()
  function findOption(node: ReactNode): Record<string, unknown> | undefined {
    if (Array.isArray(node)) return node.map(findOption).find(Boolean)
    if (!isValidElement<Record<string, unknown>>(node)) return
    if (node.props.role === 'option') return node.props
    return findOption(node.props.children as ReactNode)
  }
  const option = findOption(ComposerSuggestions({ suggestions, onChoose }))!
  const preventDefault = vi.fn()
  ;(option.onMouseDown as (event: unknown) => void)({ preventDefault })
  ;(option.onClick as () => void)()
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(onChoose).toHaveBeenCalledWith(0)
})

it('offers files after @', async () => {
  state.invoke.mockResolvedValue([{ repoId: 'repo', path: 'codex.ts' }])
  const all = await load('@')
  expect(all.choices.map((choice) => [choice.label, choice.kind])).toEqual([['project/codex.ts', 'File']])
})

it('offers /goal in a thread but not where there is no goal to set', async () => {
  state.invoke.mockResolvedValue([])
  const thread = await load('/goal')
  expect(thread.choices.map((choice) => choice.label)).toContain('/goal')
  state.values = []
  state.effects = []
  state.index = 0
  useComposerSuggestions('/goal', 5, 'task', true, undefined, undefined, false)
  state.effects.splice(0).forEach((run) => run())
  for (let i = 0; i < 8; i++) await Promise.resolve()
  state.index = 0
  const chat = useComposerSuggestions('/goal', 5, 'task', true, undefined, undefined, false)
  expect(chat.choices.map((choice) => choice.label).filter((label) => label.startsWith('/goal'))).toEqual([])
})

it('lists the host’s other threads after files, latest first, and inserts the thread as a titled link', async () => {
  state.tasks.push(
    { id: 'old', title: 'Fix login', projectId: 'p', lastActiveAt: 1, status: 'idle' },
    { id: 'new', title: 'Login page', projectId: 'p', lastActiveAt: 5, status: 'done' },
    { id: 'gone', title: 'Old login', projectId: 'p', lastActiveAt: 7, status: 'archived' },
  )
  state.invoke.mockImplementation(async (method) =>
    method === 'files.all' ? [{ repoId: 'repo', path: 'login.ts' }] : [],
  )
  const suggestions = await load('see @login')
  expect(suggestions.choices.map((choice) => [choice.label, choice.kind])).toEqual([
    ['project/login.ts', 'File'],
    ['Login page', 'Thread'],
    ['Fix login', 'Thread'],
  ])
  expect(suggestions.choose(suggestions.choices[1]!).value).toBe('see [Login page](ramu-thread:new) ')
})

it('lists the project’s pull requests after #, open first, and inserts the pull request as its link', async () => {
  const pr = (number: number, state: string, title: string) => ({
    number,
    title,
    state,
    url: `https://github.com/acme/app/pull/${number}`,
    draft: false,
    checks: null,
    reviewDecision: 'review-required',
    mergeable: 'clean',
    openThreads: 0,
  })
  state.invoke.mockImplementation(async (method) =>
    method === 'forge.allPullRequests'
      ? [
          { projectId: 'p', pullRequests: [pr(4, 'merged', 'Old'), pr(7, 'open', 'Add login')] },
          { projectId: 'other', pullRequests: [pr(9, 'open', 'Elsewhere')] },
        ]
      : [],
  )
  const suggestions = await load('about #')
  expect(state.invoke).toHaveBeenCalledExactlyOnceWith('forge.allPullRequests', true, false)
  expect(suggestions.choices.map((choice) => [choice.label, choice.kind])).toEqual([
    ['#7 Add login', 'Pull request'],
    ['#4 Old', 'Pull request'],
  ])
  expect(suggestions.pullRequests.map((entry) => entry.number)).toEqual([7, 4])
  expect(suggestions.choose(suggestions.choices[0]!).value).toBe(
    'about [#7 Add login](https://github.com/acme/app/pull/7) ',
  )
  // A number no pull request starts with leaves `#` as text, with no empty list.
  expect((await load('about #8')).visible).toBe(false)
})
