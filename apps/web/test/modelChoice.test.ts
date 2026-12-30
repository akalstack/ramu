import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { ModelChoiceValue } from '../src/settings/ModelChoice'

type Option = { value: string; label: unknown }
const state = vi.hoisted(() => ({
  combobox: undefined as { value: string; options: Option[]; onChange: (value: string) => void } | undefined,
  dropdowns: [] as { label: string; value: string; options: Option[]; onChange: (value: string) => void }[],
  login: undefined as { accountId?: string; onChange: (id: string | undefined) => void } | undefined,
}))
vi.mock('../src/i18n', () => ({ t: (value: string) => value, useLanguage() {} }))
vi.mock('@/components/combobox', () => ({
  Combobox: (props: NonNullable<typeof state.combobox>) => {
    state.combobox = props
    return null
  },
}))
vi.mock('../src/Menu', () => ({
  Dropdown: (props: (typeof state.dropdowns)[number]) => {
    state.dropdowns.push(props)
    return null
  },
}))
vi.mock('../src/models/ModelSets', () => ({
  effortDisplayName: (effort: string) => effort,
  useModelSets: () => ({
    catalogs: [
      {
        models: [
          { provider: 'claude-code', id: 'opus', name: 'Opus', efforts: ['low', 'high'], defaultEffort: 'high' },
          { provider: 'codex', id: 'gpt', name: 'GPT', efforts: [], defaultEffort: null },
        ],
      },
    ],
  }),
}))
vi.mock('../src/models/modelOptions', () => ({
  noModelText: () => 'No matching models',
  modelOption: (model: { name: string }, value: string) => ({ value, label: model.name }),
}))
vi.mock('../src/models/LoginPicker', () => ({
  LoginPicker: (props: NonNullable<typeof state.login>) => {
    state.login = props
    return null
  },
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: { visibleModels: {} } }) }))
const { ModelChoice } = await import('../src/settings/ModelChoice')

const render = (value: ModelChoiceValue) => {
  state.combobox = undefined
  state.dropdowns = []
  state.login = undefined
  const onChange = vi.fn()
  renderToStaticMarkup(createElement(ModelChoice, { label: 'Writing model', value, onChange }))
  return onChange
}

it('offers the thread’s model and the default model before every visible model', () => {
  const onChange = render(null)
  expect(state.combobox!.value).toBe('thread')
  expect(state.combobox!.options.map((option) => option.label)).toEqual([
    'Same as thread',
    'Default model',
    'Opus',
    'GPT',
  ])
  state.combobox!.onChange('default')
  expect(onChange).toHaveBeenLastCalledWith({ use: 'default' })
  state.combobox!.onChange('claude-code\nopus')
  expect(onChange).toHaveBeenLastCalledWith({ provider: 'claude-code', model: 'opus', effort: 'high' })
  render({ use: 'default' })
  expect(state.combobox!.value).toBe('default')
})

it('sets up the login a chosen model runs on, any login while it names none', () => {
  const chosen = { provider: 'claude-code' as const, model: 'opus', effort: 'high' as const }
  let onChange = render(chosen)
  expect(state.login!.accountId).toBeUndefined()
  state.login!.onChange('work')
  expect(onChange).toHaveBeenLastCalledWith({ ...chosen, accountId: 'work' })
  onChange = render({ ...chosen, accountId: 'work' })
  expect(state.login!.accountId).toBe('work')
  state.login!.onChange(undefined)
  expect(onChange).toHaveBeenLastCalledWith(chosen)
  // The thread's own model brings the thread's own login, so there is no login to choose.
  render(null)
  expect(state.login).toBeUndefined()
})
