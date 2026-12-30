import { rowText } from './rowText'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { RECOMMENDED_MCP_SERVERS } from '@ramu/shared/mcpCatalog'
import type { ToolSuggestionView } from '@ramu/shared/toolSuggestions'
import { ToolSuggestionCard } from '../src/views/agent/components/ToolSuggestionCard'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { OpenRows } from '../src/views/agent/lib/openRows'

const state = vi.hoisted(() => ({
  buttons: [] as ComponentProps<'button'>[],
  view: null as unknown,
  skillReviews: [] as unknown[][],
  invoke: vi.fn(),
  host: 'local',
}))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: state.view, refetch: vi.fn() }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: state.host, invoke: state.invoke }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: () => () => {} }) }))
vi.mock('../src/settings/AppSettings', () => ({
  useOptionalAppSettings: () => ({ preferences: { providerBinaries: {} } }),
}))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key }))
vi.mock('../src/ipc', () => ({ ramu: { invoke: vi.fn() } }))
vi.mock('../src/connectors/parts', () => ({ brandOf: () => null }))
vi.mock('../src/connectors/openToolSettings', () => ({
  reviewSkillInstall: (...args: unknown[]) => state.skillReviews.push(args),
}))
vi.mock('@/components/brand-icon', () => ({ BrandIcon: () => null }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    state.buttons.push(props)
    return createElement('button', props)
  },
}))

beforeEach(() => {
  state.buttons = []
  state.skillReviews = []
  state.host = 'local'
  state.invoke.mockReset()
})

const view = (overrides: Partial<ToolSuggestionView> = {}): ToolSuggestionView => ({
  card: {
    id: '00000000-0000-4000-8000-000000000001',
    sessionId: 'session',
    taskId: 'task',
    projectId: 'project-1',
    tool: { kind: 'skill', source: 'acme/skills', name: 'release-notes' },
    title: 'Release notes',
    description: 'Drafts release notes from commits',
    signIn: false,
    reason: { kind: 'link', host: 'github.com' },
    dismissed: false,
    createdAt: 1,
  },
  status: { state: 'open' },
  canTurnOn: true,
  canAnswer: true,
  ...overrides,
})

const render = (value: ToolSuggestionView, open = false) => {
  state.view = value
  return renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: new OpenMemory([[`tool-suggestion:${value.card.id}`, open]]) },
      createElement(ToolSuggestionCard, { cardId: value.card.id }),
    ),
  )
}
/** The row's own buttons, without the one that opens it. */
const actions = () => state.buttons.filter((button) => typeof button.children === 'string')
const labels = () => actions().map((button) => String(button.children))

it('offers the likely way to turn a tool on and Not now on the row, and the other way once opened', () => {
  render(view())
  expect(labels()).toEqual(['Not now', 'Turn on for this repository'])
  state.buttons = []
  const html = render(view(), true)
  expect(labels()).toEqual(['Not now', 'Turn on for this repository', 'Turn on everywhere'])
  expect(html).toContain('Drafts release notes from commits')
  expect(html).toContain('This thread links to github.com.')
})

it('opens the skill’s install review for this project, through Settings', () => {
  render(view())
  actions()[1]!.onClick?.({} as never)
  expect(state.skillReviews).toEqual([['acme/skills', 'release-notes', 'project-1', state.host]])
})

it('keeps Not now on another device and says where to turn the tool on', () => {
  const html = render(view({ canTurnOn: false }))
  expect(labels()).toEqual(['Not now'])
  expect(html).toContain('Change settings over an encrypted connection')
})

it('shows a viewer device the card without its buttons', () => {
  const html = render(view({ canAnswer: false }))
  expect(labels()).toEqual([])
  expect(html).toContain('Release notes')
  expect(html).not.toContain('Change settings over an encrypted connection')
})

it('settles to one line once on or hidden, which opens to what the tool does and why', () => {
  const on = render(view({ status: { state: 'on' } }))
  expect(rowText(on)).toMatch(/^On · Release notes/)
  expect(on).toContain('aria-expanded="false"')
  expect(on).not.toContain('This thread links to github.com.')
  expect(labels()).toEqual([])
  state.view = view({ status: { state: 'dismissed' } })
  const opened = renderToStaticMarkup(
    createElement(
      OpenRows.Provider,
      { value: new OpenMemory([[`tool-suggestion:${view().card.id}`, true]]) },
      createElement(ToolSuggestionCard, { cardId: view().card.id }),
    ),
  )
  expect(rowText(opened)).toMatch(/^Hidden for this repository · Release notes/)
  expect(opened).toContain('aria-expanded="true"')
  expect(opened).toContain('Drafts release notes from commits')
  expect(opened).toContain('This thread links to github.com.')
})

it('asks for a sign-in a server still needs', () => {
  const signIn = render(
    view({
      card: { ...view().card, tool: { kind: 'mcp', name: 'figma' }, title: 'Figma', signIn: true },
      status: { state: 'sign-in', connectionId: 'c1' },
    }),
  )
  expect(labels()).toEqual(['Sign in'])
  expect(signIn).toContain('Sign in to Figma to finish turning it on.')
})

it('shows the agent’s own reason, and opens a suggested skill’s review where the agent thinks it belongs', () => {
  const html = render(
    view({
      card: {
        ...view().card,
        tool: { kind: 'skill', source: 'acme/skills', name: 'release-notes' },
        title: 'release-notes',
        description: '',
        reason: { kind: 'agent', reason: 'It drafts release notes from commits.', scope: 'everywhere' },
      },
    }),
    true,
  )
  expect(html).toContain('Suggested by the agent: It drafts release notes from commits.')
  actions()[1]!.onClick?.({} as never)
  expect(state.skillReviews).toEqual([['acme/skills', 'release-notes', undefined, state.host]])
})

it('turns a server on for the logins of the computer it is added on, not this one’s', async () => {
  state.host = 'studio'
  state.invoke.mockImplementation(async (method: string) => {
    if (method === 'settings.app.get')
      return { providerBinaries: { 'claude-code': { accounts: [{ id: 'studio-login' }] } } }
    if (method === 'mcpConnectors.save') return { id: 'server', providers: ['claude-code'] }
  })
  render(
    view({
      card: { ...view().card, tool: { kind: 'mcp', name: RECOMMENDED_MCP_SERVERS[0]!.name }, title: 'Server' },
    }),
  )
  state.buttons.find((button) => button.children === 'Turn on for this repository')!.onClick!({} as never)
  await vi.waitFor(() =>
    expect(state.invoke).toHaveBeenCalledWith(
      'mcpConnectors.turnOn',
      'server',
      expect.arrayContaining([{ provider: 'claude-code', accountId: 'studio-login' }]),
    ),
  )
})
