import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { translate } from '@ramu/shared/i18n'
import { ModelSetsEditor } from '../src/settings/ModelSetsEditor'

const controls = vi.hoisted(
  () =>
    new Map<
      string,
      { options: { value: string; label: string }[]; value: string; onChange: (value: string) => void }
    >(),
)
vi.mock('../src/i18n', () => ({ t: (value: string) => value }))
vi.mock('../src/settings/SettingsScope', () => ({
  SettingsField: ({ children }: { children: ReactNode }) => children,
  SettingTitleHosts: () => null,
}))
vi.mock('../src/settings/ModelStepCard', () => ({ ModelStepCard: () => null }))
vi.mock('../src/settings/ModelChoice', () => ({ ModelChoice: () => null }))
vi.mock('../src/models/ModelSets', () => ({ modelStepName: (step: { name: string }) => step.name }))
vi.mock('../src/Menu', () => ({
  Dropdown: (props: {
    label: string
    options: { value: string; label: string }[]
    value: string
    onChange: (value: string) => void
  }) => {
    controls.set(props.label, props)
    return createElement('span', null, props.label)
  },
}))

it('offers both selection flows and changes only the presentation preference', () => {
  const draft = recommendedSets([])
  let saved = draft
  const html = renderToStaticMarkup(
    createElement(ModelSetsEditor, {
      draft,
      setDraft: (value) => {
        saved = typeof value === 'function' ? value(saved) : value
      },
      selected: draft.defaultSetId,
      setSelected() {},
      catalogs: [],
      busy: false,
      onRestore() {},
      onRefresh() {},
    }),
  )
  expect(html).toContain(
    'Whether choosing a model starts from your presets or from every model. The effort is always under the list.',
  )
  const control = controls.get('Model picker style')!
  expect(control.options).toEqual([
    { value: 'model', label: 'Presets' },
    { value: 'effort', label: 'Model, then effort' },
  ])
  control.onChange('effort')
  expect(saved.defaultBarMode).toBe('effort')
  expect(saved.sets).toBe(draft.sets)
  expect(saved.defaultStepId).toBe(draft.defaultStepId)
  for (const text of ['Model picker style', 'Presets', 'Model, then effort'])
    expect(translate('id', text)).not.toBe(text)
})

it('shows the automatic preset without editing controls, while custom presets stay editable', () => {
  const draft = recommendedSets([])
  draft.sets.push({ id: 'custom', name: 'My models', steps: [{ ...draft.sets[0]!.steps[0]!, id: 'custom-step' }] })
  const render = (selected: string) =>
    renderToStaticMarkup(
      createElement(ModelSetsEditor, {
        draft,
        selected,
        setDraft() {},
        setSelected() {},
        catalogs: [],
        busy: false,
        onRestore() {},
        onRefresh() {},
      }),
    )
  const automatic = render('recommended')
  expect(automatic).toContain('Default updates automatically from active providers.')
  expect(automatic).toContain('aria-label="Models in the automatic preset"')
  expect(automatic).toContain('GPT-6.1 Sol Low')
  expect(automatic).not.toContain('Preset name')
  expect(automatic).not.toContain('Add model')
  expect(automatic).toMatch(/<button[^>]*aria-label="Remove model preset"[^>]*disabled/)
  const custom = render('custom')
  expect(custom).toContain('Preset name')
  expect(custom).toContain('Add model')
  // One model reads as one, in a phrase that translates whole.
  expect(custom).toContain('{0} of {1} models')
  expect(custom).not.toContain('Models in the automatic preset')
  expect(translate('id', 'Models in the automatic preset')).not.toBe('Models in the automatic preset')
  expect(translate('id', '{0} of {1} models')).toContain('{0}')
})
