// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings } from '@ramu/shared/types'
import { ModelBar } from '../src/models/ModelBar'

const model = (id: string, name: string, efforts: string[], defaultEffort: string | null) => ({
  provider: 'claude-code',
  id,
  name,
  efforts,
  defaultEffort,
  isDefault: id === 'opus',
})
const state = vi.hoisted(() => ({ preferences: { sets: [] as unknown[], defaultBarMode: 'effort' } }))
const catalogs = [
  {
    provider: 'claude-code',
    models: [
      model('opus', 'Opus', ['low', 'medium', 'high', 'max'], 'high'),
      model('sonnet', 'Sonnet', ['low', 'medium', 'high'], 'medium'),
      model('haiku', 'Haiku', [], null),
      model('single', 'Single', ['high'], 'high'),
    ],
  },
]
vi.mock('../src/i18n', () => ({
  t: (text: string, vars: Record<string, unknown> = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key])),
  useLanguage: () => 'en',
}))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: { favoriteModels: [], fontSize: 14 }, save: async () => {} }),
}))
vi.mock('../src/settings/Usage', () => ({
  useUsage: () => [],
  useAccountUsage: () => [],
  limitLines: () => '',
  resetText: () => '',
}))
vi.mock('../src/settings/modelLimits', () => ({
  useModelLimits: () => ({ provider: () => undefined, model: () => undefined }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/models/AccountPicker', () => ({
  AccountList: () => null,
  AccountRow: () => null,
  useLoginChoices: () => null,
}))
vi.mock('../src/models/ModelSets', () => ({
  effortDisplayName: (effort: string | null) => (effort ? effort[0]!.toUpperCase() + effort.slice(1) : ''),
  modelDisplayName: (name: string) => name,
  modelStepName: (step: { name: string }) => step.name,
  useModelSets: () => ({ catalogs, preferences: state.preferences, reload: async () => {} }),
}))

beforeEach(() => {
  state.preferences = { sets: [], defaultBarMode: 'effort' }
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const start: AgentSettings = { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'opus', effort: 'high' }
/** The bar over settings that change as a thread's do. */
async function openMenu(initial = start, running = false) {
  const changes: AgentSettings[] = []
  let shown = initial
  const bar = () =>
    createElement(ModelBar, {
      settings: shown,
      disabled: false,
      running,
      onChange: (next: AgentSettings) => {
        changes.push(next)
        shown = next
        view.rerender(bar())
      },
    })
  const view = render(bar())
  fireEvent.click(screen.getByRole('button', { name: 'Model and effort controls' }))
  await screen.findByRole('group', { name: 'Effort' })
  return changes
}
const row = () => screen.getByRole('group', { name: 'Effort' })
// The thumb is hidden until the browser has measured it, which jsdom never does.
const slider = () => within(row()).getByLabelText('Reasoning effort level', { selector: 'input' })
const pick = (name: string) => fireEvent.click(screen.getByRole('menuitemradio', { name: new RegExp(name) }))

it('changes the effort at once with the arrows, and the menu stays open', async () => {
  const changes = await openMenu()
  expect(slider().getAttribute('aria-valuetext')).toBe('High')
  fireEvent.keyDown(slider(), { key: 'ArrowRight' })
  expect(changes.map((change) => change.effort)).toEqual(['max'])
  expect(slider().getAttribute('aria-valuetext')).toBe('Max')
  fireEvent.keyDown(slider(), { key: 'ArrowLeft' })
  expect(changes.at(-1)!.effort).toBe('high')
  expect(screen.getByPlaceholderText(/search/i)).toBeTruthy()
})

it("keeps the effort on a model that has it, and otherwise shows that model's default", async () => {
  const changes = await openMenu()
  pick('Sonnet')
  expect(changes.at(-1)).toMatchObject({ model: 'sonnet', effort: 'high' })
  expect(slider().getAttribute('aria-valuetext')).toBe('High')
  cleanup()
  const others = await openMenu({ ...start, effort: 'max' })
  pick('Sonnet')
  expect(others.at(-1)).toMatchObject({ model: 'sonnet', effort: 'medium' })
  expect(slider().getAttribute('aria-valuetext')).toBe('Medium')
})

it('keeps the row, in the same height, for a model without levels', async () => {
  await openMenu()
  const height = (element: HTMLElement) => element.className.match(/\bh-\S+/)![0]
  const before = height(row())
  pick('Haiku')
  expect(within(row()).getByText('No effort setting')).toBeTruthy()
  expect(within(row()).queryByLabelText('Reasoning effort level')).toBeNull()
  expect(height(row())).toBe(before)
})

it('draws a stop for every level, and no slider where there is only one', async () => {
  await openMenu()
  expect(row().querySelectorAll('[data-slot="slider-stop"]')).toHaveLength(4)
  pick('Sonnet')
  expect(row().querySelectorAll('[data-slot="slider-stop"]')).toHaveLength(3)
  pick('Single')
  expect(within(row()).getByText('High')).toBeTruthy()
  expect(within(row()).queryByLabelText('Reasoning effort level')).toBeNull()
})

it('has one Tab stop in the list, so Tab goes from the list to the effort', async () => {
  await openMenu()
  const rows = screen.getAllByRole('menuitemradio')
  expect(rows.map((entry) => entry.tabIndex).filter((index) => index === 0)).toHaveLength(1)
  const chosen = rows.find((entry) => entry.tabIndex === 0)!
  expect(chosen.getAttribute('aria-checked')).toBe('true')
  // Nothing inside or after the chosen row takes focus before the effort does.
  expect(chosen.compareDocumentPosition(row()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect([...chosen.querySelectorAll('button')].every((button) => button.tabIndex === -1)).toBe(true)
})

it('waits five seconds with a model chosen during a turn, and carries an effort changed meanwhile', async () => {
  const changes = await openMenu(start, true)
  vi.useFakeTimers()
  pick('Sonnet')
  fireEvent.keyDown(slider(), { key: 'ArrowLeft' })
  expect(changes).toEqual([])
  act(() => void vi.advanceTimersByTime(5200))
  expect(changes).toHaveLength(1)
  expect(changes[0]).toMatchObject({ model: 'sonnet', effort: 'medium' })
})

it('opens on the presets while one is in use, and a step sets the model and its effort together', async () => {
  const step = (id: string, name: string, model: string, effort: string) => ({
    id,
    name,
    provider: 'claude-code',
    model,
    effort,
  })
  state.preferences = {
    defaultBarMode: 'model',
    sets: [
      {
        id: 'daily',
        name: 'Daily',
        steps: [step('a', 'Opus High', 'opus', 'high'), step('b', 'Light', 'sonnet', 'low')],
      },
    ],
  }
  const changes = await openMenu()
  fireEvent.click(screen.getByRole('menuitemradio', { name: /Light/ }))
  expect(changes.at(-1)).toMatchObject({ model: 'sonnet', effort: 'low' })
  expect(slider().getAttribute('aria-valuetext')).toBe('Low')
})
