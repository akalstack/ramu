import { describe, expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { recommendedSets } from '@ramu/shared/providers/modelDefaults'
import { draftKey, restoreBefore, savedBefore } from '../src/settings/applyAtOnce'

describe('unsaved settings', () => {
  const models = recommendedSets([])

  it('are recognised after a refused save replaced the objects that hold them', () => {
    const apply = () => {}
    const key = () =>
      draftKey(
        structuredClone(DEFAULT_APP_PREFERENCES),
        structuredClone(models),
        ['shareUsage'],
        new Map([['name', { value: 'Ana', saved: '', apply }]]),
      )
    expect(key()).toBe(key())
    expect(draftKey(DEFAULT_APP_PREFERENCES, models, ['shareUsage', 'shareUsage'], [])).toBe(
      draftKey(DEFAULT_APP_PREFERENCES, models, ['shareUsage'], []),
    )
  })

  it('undo a first provider change with a blank program path, which the host requires', () => {
    const changed = {
      ...DEFAULT_APP_PREFERENCES,
      providerBinaries: { codex: { binary: '', autoUpdate: true } },
    }
    const before = savedBefore(
      DEFAULT_APP_PREFERENCES,
      ['providerBinaries.codex.binary', 'providerBinaries.codex.autoUpdate'],
      null,
      [],
    )
    expect(restoreBefore(changed, before).providerBinaries.codex).toEqual({ binary: '' })
  })
})
