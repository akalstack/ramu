import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { ProjectSetup, ProjectSkill } from '@ramu/shared/mcp'
import { ProviderFound } from '../src/connectors/ProviderFound'
import { AgentSetup } from '../src/settings/AgentSetup'

let viewOnly = false
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`)),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: '', invoke: vi.fn() }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => viewOnly }))
vi.mock('../src/settings/AppSettings', () => ({ useOptionalAppSettings: () => null }))
vi.mock('../src/settings/RulesSettings', () => ({ RulesSettings: () => 'Rules list' }))
vi.mock('../src/Menu', () => ({ Dialog: () => null, Dropdown: () => null }))
vi.mock('../src/ipc', () => ({ ramu: { invoke: vi.fn(async () => undefined) } }))

const skill = (overrides: Partial<ProjectSkill>): ProjectSkill => ({
  name: 'review-pr',
  description: 'Reviews a pull request.',
  providers: ['claude-code', 'opencode'],
  nativeProviders: ['claude-code', 'opencode'],
  shared: false,
  shareScope: 'default',
  scope: 'user',
  sources: [{ scope: 'user', label: 'Claude', file: '~/.claude/skills/review-pr/SKILL.md', enabled: true }],
  nameConflict: false,
  ...overrides,
})

function render(setup: Partial<ProjectSetup>, viewer = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['mcp-projects', ''], [{ id: 'project', name: 'Lionparcel' }])
  client.setQueryData(['mcp-settings', ''], { canAdminister: true, connections: [] })
  // The screen opens on every project; a project is picked to see its own items or make an exception.
  client.setQueryData(['project-setup', '', 'all'], {
    projectId: null,
    roots: [],
    mcp: [],
    skills: [],
    diagnostics: [],
    ...setup,
  })
  viewOnly = viewer
  try {
    return renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(ProviderFound, { kind: 'skills' })),
    )
  } finally {
    client.clear()
  }
}

it('lists skills with where they come from', () => {
  const html = render({
    skills: [
      {
        name: 'review-pr',
        description: 'Reviews a pull request.',
        providers: ['claude-code', 'opencode'],
        nativeProviders: ['claude-code', 'opencode'],
        shared: false,
        shareScope: 'default',
        scope: 'project',
        sources: [
          {
            scope: 'project',
            label: 'agent-knowledge-workflow',
            file: '.claude/skills/review-pr/SKILL.md',
            enabled: true,
          },
        ],
        nameConflict: false,
      },
    ],
  })
  expect(html).toContain('review-pr')
  expect(html).toContain('Share review-pr with every provider and account')
  expect(html).toContain('From agent-knowledge-workflow/.claude/skills/review-pr/SKILL.md')
})

it('keeps only Rules and Environment variables in Agent setup', () => {
  const html = renderToStaticMarkup(createElement(AgentSetup, { environment: 'Variables' }))
  expect(html).toContain('Rules')
  expect(html).toContain('Environment variables')
  expect(html).not.toContain('MCP servers')
  expect(html).not.toContain('Skills')
})

it('opens on every project, says so, and counts the projects that chose differently', () => {
  const html = render({ skills: [skill({ shared: true, shareScope: 'host', exceptions: 2 })] })
  expect(html).toContain('Your settings')
  expect(html).toContain('Every repository. Choose one to see its own skills, or to make an exception.')
  expect(html).toContain('Different in 2 repositories')
})

it('leaves MCP servers to their own page, and says when no agent has a skill', () => {
  const html = render({})
  expect(html).toContain('None of your agents has skills of its own.')
  expect(html).not.toContain('MCP')
})

it('keeps setup readable but disables sharing when a cached admin snapshot belongs to a viewer', () => {
  const html = render({ skills: [skill({})] }, true)
  expect(html).toContain('review-pr')
  expect(html).toMatch(
    /aria-label="Share review-pr with every provider and account"[^>]*disabled|disabled[^>]*aria-label="Share review-pr/,
  )
})
