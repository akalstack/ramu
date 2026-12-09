import { expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES, type AppPreferences, type FallbackStep } from '@ramu/shared/types'
import { applyTokenChoices, FEWEST_TOKENS, sameChoices, tokenChoicesOf } from '../src/onboarding/tokenChoices'

const step: FallbackStep = { id: 's', provider: 'claude-code', model: 'opus', effort: 'high' }
const prefs = (patch: Partial<AppPreferences> = {}): AppPreferences => ({ ...DEFAULT_APP_PREFERENCES, ...patch })

it('reads the switches from the saved preferences, so Continue alone keeps them', () => {
  const choices = tokenChoicesOf(prefs())
  expect(sameChoices(tokenChoicesOf(applyTokenChoices(prefs(), choices)), choices)).toBe(true)
  // An advisor without a model is off, whatever its switch says.
  expect(tokenChoicesOf(prefs({ advisor: { enabled: true, step: null } })).advisor).toBe(false)
})

it('spends the fewest tokens with only tool search on', () => {
  const next = applyTokenChoices(prefs({ advisor: { enabled: true, step } }), FEWEST_TOKENS)
  expect(next.intelligence).toMatchObject({ toolSearch: true, crossThreadRecall: false, learning: 'off' })
  expect(next.goals.mode).toBe('manual')
  expect(next.advisor.enabled).toBe(false)
  expect(next.autoTitles).toBe(false)
  expect(sameChoices(tokenChoicesOf(next), FEWEST_TOKENS)).toBe(true)
})

it('turns learning on to ask first, and keeps learning that already saved by itself', () => {
  const on = { ...FEWEST_TOKENS, learning: true }
  const off = prefs({ intelligence: { ...DEFAULT_APP_PREFERENCES.intelligence, learning: 'off' } })
  expect(applyTokenChoices(off, on).intelligence.learning).toBe('review')
  const auto = prefs({ intelligence: { ...DEFAULT_APP_PREFERENCES.intelligence, learning: 'auto' } })
  expect(applyTokenChoices(auto, on).intelligence.learning).toBe('auto')
})

it('gives the advisor a model when it is turned on, and leaves it off with none to give', () => {
  const on = { ...FEWEST_TOKENS, advisor: true }
  expect(applyTokenChoices(prefs(), on, step).advisor).toEqual({ enabled: true, step })
  expect(applyTokenChoices(prefs(), on, null).advisor.enabled).toBe(false)
  const kept = { ...step, id: 'kept' }
  expect(applyTokenChoices(prefs({ advisor: { enabled: false, step: kept } }), on, step).advisor.step).toBe(kept)
})
