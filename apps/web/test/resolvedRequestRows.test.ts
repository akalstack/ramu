import { rowText } from './rowText'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { AgentElicitation, AgentEvent } from '@ramu/shared/types'
import type { SettingsChangeCard as Card } from '@ramu/shared/settingsChanges'
import { ElicitationCard } from '../src/chat/ElicitationCard'
import { SecretRequestCard } from '../src/chat/SecretRequestCard'
import { SettingsChangeCard } from '../src/settings/SettingsChangeCard'
import { OpenMemory } from '@ramu/shared/chat/openFolds'
import { OpenRows } from '../src/views/agent/lib/openRows'

const state = vi.hoisted(() => ({ card: null as unknown }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', isLocal: true, invoke: vi.fn() }) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => false }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: state.card, isPending: false, refetch: vi.fn() }),
}))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: () => () => {} }) }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key }))

/** Draws a settled request with its row opened (`open`) or closed, as the reader left it. */
const draw = (key: string, open: boolean, element: ReactElement) =>
  renderToStaticMarkup(createElement(OpenRows.Provider, { value: new OpenMemory([[key, open]]) }, element))

const form: AgentElicitation = {
  requestId: 'e1',
  serverName: 'Linear',
  message: 'Pick the team that owns this issue',
  mode: 'form',
  fields: [
    {
      id: 'team',
      label: 'Team',
      type: 'string',
      required: true,
      options: [{ value: 'eng', label: 'Engineering' }],
    },
    { id: 'urgent', label: 'Urgent', type: 'boolean', required: false, options: [] },
  ],
}

it('settles a submitted MCP form to one line that opens to its message and what was sent', () => {
  const props = {
    sessionId: 's',
    request: form,
    status: { answers: { team: 'eng', urgent: 'false' }, drafts: {}, waiting: false, outcome: 'answered' },
    pending: false,
  }
  const closed = draw('elicitation:e1', false, createElement(ElicitationCard, props))
  expect(rowText(closed)).toContain('Submitted · Linear')
  expect(rowText(closed)).toContain('Pick the team that owns this issue')
  expect(closed).toContain('aria-expanded="false"')
  expect(closed).not.toContain('<fieldset')
  const opened = draw('elicitation:e1', true, createElement(ElicitationCard, props))
  expect(opened).toContain('aria-expanded="true"')
  expect(opened).toContain('>Sent<')
  expect(opened).toMatch(/Team<\/dt><dd[^>]*>Engineering</)
  expect(opened).toMatch(/Urgent<\/dt><dd[^>]*>No</)
})

it('opens a declined form to the fields it asked for, with no values', () => {
  const opened = draw(
    'elicitation:e1',
    true,
    createElement(ElicitationCard, {
      sessionId: 's',
      request: form,
      status: { answers: {}, drafts: { team: 'eng' }, waiting: false, outcome: 'declined' },
      pending: false,
    }),
  )
  expect(rowText(opened)).toContain('Declined · Linear')
  expect(opened).toContain('>Fields<')
  expect(opened).not.toContain('Engineering')
})

it('settles a secret request to one line that opens to why and where, never a value', () => {
  const request: Extract<AgentEvent, { kind: 'secret-request' }> = {
    kind: 'secret-request',
    requestId: 'k1',
    label: 'Vercel token',
    reason: 'Deploys the preview',
    envName: 'VERCEL_TOKEN',
    url: 'https://vercel.com/account/tokens',
  }
  const props = { sessionId: 's', request, pending: false, outcome: 'saved-env' }
  const closed = draw('secret:k1', false, createElement(SecretRequestCard, props))
  expect(rowText(closed)).toContain('Saved and kept as VERCEL_TOKEN · Vercel token')
  expect(closed).not.toContain('type="password"')
  const opened = draw('secret:k1', true, createElement(SecretRequestCard, props))
  expect(opened).toContain('Deploys the preview')
  expect(opened).toContain('Environment variable')
  expect(opened).toContain('https://vercel.com/account/tokens')
  expect(opened).not.toContain('type="password"')
})

const settingsCard = (overrides: Partial<Card> = {}): Card => ({
  id: 'c1',
  sessionId: 's',
  taskId: 't',
  reason: 'You asked for a quieter screen',
  rows: [
    { path: 'appearance.motion', section: 'appearance', title: 'Reduce motion', before: false, value: true },
  ] as Card['rows'],
  state: 'applied',
  createdAt: 1,
  ...overrides,
})

it('settles an applied settings change to one line with Undo, opening to what changed and why', () => {
  state.card = settingsCard()
  const closed = draw('settings-change:c1', false, createElement(SettingsChangeCard, { cardId: 'c1' }))
  expect(rowText(closed)).toContain('Applied · Change a setting: Reduce motion')
  expect(closed).toContain('>Undo<')
  expect(closed).not.toContain('You asked for a quieter screen')
  const opened = draw('settings-change:c1', true, createElement(SettingsChangeCard, { cardId: 'c1' }))
  expect(opened).toContain('You asked for a quieter screen')
  expect(opened).toContain('Off →')
  expect(opened).toContain('>On<')
})

it('shows what a waiting settings change would do beside Apply, without opening it', () => {
  state.card = settingsCard({ state: 'waiting' })
  const html = draw('settings-change:c1', false, createElement(SettingsChangeCard, { cardId: 'c1' }))
  expect(html).toContain('>Apply<')
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('Off →')
})
