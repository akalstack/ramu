import { createContext, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type AppPreferences } from '@ramu/shared/types'

type Options = { value: string; label: string; note?: string; disabled?: boolean }[]
type Shown = { label: string; value: string; options: Options; onChange: (value: string) => void }
const state = vi.hoisted(() => ({ dropdowns: [] as Shown[], preferences: {} as AppPreferences }))
const catalogs = vi.hoisted(() => [
  {
    provider: 'claude-code',
    models: [
      {
        provider: 'claude-code',
        id: 'opus',
        name: 'Opus',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        isDefault: true,
      },
    ],
  },
])

vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), bridge: {}, ramu: {} }))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage() {},
}))
vi.mock('../src/Menu', () => ({
  Dropdown: (props: Shown) => {
    state.dropdowns.push(props)
    return null
  },
}))
vi.mock('@/components/combobox', () => ({ Combobox: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsField: ({ children }: { children: React.ReactNode }) => children,
  SettingTitleHosts: () => null,
  SettingsScopeContext: createContext(null),
  useSettingsInvoke: () => async () => ({ model: null }),
}))
vi.mock('@/components/settings-row', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => children
  return { SettingsRow: Pass, SettingsTitle: Pass, SettingsGroupTitle: Pass, SettingsLabel: () => null }
})
vi.mock('../src/models/LoginBadge', () => ({ LoginBadge: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  effortDisplayName: (effort: string) => effort,
  modelStepName: () => 'Opus',
  useModelSets: () => ({ catalogs }),
}))
vi.mock('../src/models/modelOptions', () => ({
  noModelText: () => 'No matching models',
  modelOption: (_model: unknown, value: string) => ({ value, label: value }),
  missingModelOption: (_p: unknown, _m: unknown, value: string) => ({ value, label: value }),
}))
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: state.preferences }) }))
vi.mock('../src/settings/accountNames', () => ({
  useAccountLabel: () => (_provider: string, id: string) => `Login ${id}`,
  useAccountNamesShown: () => true,
}))
vi.mock('../src/settings/Usage', () => ({
  useAccountLogins: () => ({}),
  useAccountUsage: () => [],
  useUsage: () => [],
  limitLines: () => '',
  usageTone: () => '',
}))
const { ANY_LOGIN } = await import('@ramu/shared/providers/loginChoices')
const { ModelChoice } = await import('../src/settings/ModelChoice')
const { ModelStepCard } = await import('../src/settings/ModelStepCard')
const { ModelSetup } = await import('../src/onboarding/ModelSetup')
const { AdvisorSettings, FallbackSettings, PullRequestReviewSettings } =
  await import('../src/settings/FallbackSettings')

const several = { 'claude-code': { binary: '', accounts: [{ id: 'work' }] } }
const step = { id: 's', provider: 'claude-code' as const, model: 'opus', effort: null, name: 'Opus' }
const named = { ...step, accountId: 'work' }
beforeEach(() => {
  state.dropdowns = []
  state.preferences = { ...DEFAULT_APP_PREFERENCES, providerBinaries: several }
})
const noop = () => {}
const card = (entry: typeof step, onUpdate: (value: unknown) => void) =>
  createElement(ModelStepCard, {
    step: entry,
    index: 0,
    count: 1,
    models: catalogs[0]!.models as never,
    catalogs: catalogs as never,
    busy: false,
    onMove: noop,
    onRemove: noop,
    onUpdate,
  })
const settings = (patch: Partial<AppPreferences>) => ({ ...state.preferences, ...patch })
const setup = (accountId?: string, fallback: object | null = null, answer: 'add' | 'skip' | null = null) =>
  createElement(ModelSetup, {
    model: { provider: 'claude-code', model: 'opus', effort: null, ...(accountId ? { accountId } : {}) },
    modelName: 'Opus',
    onLogin: noop,
    fallback: fallback as never,
    fallbackName: 'GPT Low',
    answer,
    onAnswer: noop,
  })
const logins = () => state.dropdowns.filter((entry) => /login/i.test(entry.label))

describe('one login picker everywhere', () => {
  it.each([
    ['a model step', (s: typeof step) => card(s, noop)],
    [
      'a work or started-thread model',
      (s: typeof step) => createElement(ModelChoice, { label: 'M', value: s, onChange: noop }),
    ],
    [
      'a fallback row',
      (s: typeof step) =>
        createElement(FallbackSettings, {
          value: settings({ fallback: { ...DEFAULT_APP_PREFERENCES.fallback, order: [s] } }),
          onChange: noop,
          busy: false,
        }),
    ],
    [
      'the advisor',
      (s: typeof step) =>
        createElement(AdvisorSettings, {
          value: settings({ advisor: { enabled: true, step: s } }),
          onChange: noop,
          busy: false,
        }),
    ],
    [
      'the review model',
      (s: typeof step) =>
        createElement(PullRequestReviewSettings, {
          value: settings({ pullRequestReview: { enabled: true, step: s } }),
          onChange: noop,
          busy: false,
        }),
    ],
    ['onboarding', (s: typeof step & { accountId?: string }) => setup(s.accountId)],
  ])('%s offers the same choices, and none for a single login', (_place, render) => {
    renderToStaticMarkup(render(step))
    expect(logins()).toHaveLength(1)
    expect(logins()[0]!.value).toBe('')
    expect(logins()[0]!.options.map((option) => option.label)).toEqual([ANY_LOGIN, 'Login default', 'Login work'])
    state.dropdowns = []
    renderToStaticMarkup(render(named))
    expect(logins()[0]!.value).toBe('work')
    state.dropdowns = []
    state.preferences = { ...state.preferences, providerBinaries: {} }
    renderToStaticMarkup(render(step))
    expect(logins()).toEqual([])
  })

  it('stores no login for any login', () => {
    const onUpdate = vi.fn()
    renderToStaticMarkup(card(named, onUpdate))
    logins()[0]!.onChange('')
    expect(onUpdate.mock.calls[0]![0]).toStrictEqual(step)
    logins()[0]!.onChange('default')
    expect(onUpdate.mock.calls[1]![0]).toStrictEqual({ ...step, accountId: 'default' })
  })

  it('offers any login right beside a login that is gone', () => {
    const html = renderToStaticMarkup(card({ ...step, accountId: 'gone' } as typeof step, noop))
    expect(html).toContain('Use any login')
    expect(logins()[0]!.options.at(-1)!.label).toBe('Removed login')
  })
})

describe('onboarding model setup', () => {
  const fallback = { provider: 'codex', model: 'gpt', effort: 'low' }
  it('is left out with one login and one provider', () => {
    state.preferences = { ...state.preferences, providerBinaries: {} }
    expect(renderToStaticMarkup(setup())).toBe('')
  })
  it('asks only about the limit with one login and several providers', () => {
    state.preferences = { ...state.preferences, providerBinaries: {} }
    const html = renderToStaticMarkup(setup(undefined, fallback))
    expect(logins()).toEqual([])
    expect(html).toContain('Continue on GPT Low with Codex')
    expect(html).toContain('>Add<')
    expect(html).toContain('>Skip<')
    expect(html).toContain('You can change this later in Settings › Models.')
  })
  it('says what was answered, with a way back', () => {
    expect(renderToStaticMarkup(setup(undefined, fallback, 'add'))).toContain('Added')
    expect(renderToStaticMarkup(setup(undefined, fallback, 'skip'))).toContain('Skipped. Ramu keeps its own order.')
    expect(renderToStaticMarkup(setup(undefined, fallback, 'skip'))).toContain('Undo')
  })
})
