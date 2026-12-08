import { describe, expect, it } from 'vitest'
import { bisectBatch, checksAfterUpdate, fullSuiteChoices, fullSuiteRunsOn } from '../src/landing'
import { translate } from '../src/i18n'

describe('where a batch’s full suite runs', () => {
  const facts = { ci: true, pushes: true, loaded: false }

  it('follows the choice when the repository has CI and the landing pushes', () => {
    expect(fullSuiteRunsOn('local', facts)).toBe('local')
    expect(fullSuiteRunsOn('ci', facts)).toBe('ci')
  })

  it('goes to CI automatically only while the host is loaded', () => {
    expect(fullSuiteRunsOn('auto', facts)).toBe('local')
    expect(fullSuiteRunsOn('auto', { ...facts, loaded: true })).toBe('ci')
  })

  it('runs here when there is no CI, or the landing does not push, whatever was chosen', () => {
    expect(fullSuiteRunsOn('ci', { ...facts, ci: false })).toBe('local')
    expect(fullSuiteRunsOn('ci', { ...facts, pushes: false })).toBe('local')
    expect(fullSuiteRunsOn('auto', { ci: false, pushes: true, loaded: true })).toBe('local')
  })
})

describe('checks after updating from main', () => {
  it('needs only the quick check after a clean update that touched none of the branch’s files', () => {
    expect(checksAfterUpdate({ conflicts: 0, incoming: ['docs/a.md'], own: ['src/a.ts'] })).toBe('quick')
    expect(checksAfterUpdate({ conflicts: 0, incoming: [], own: ['src/a.ts'] })).toBe('quick')
  })

  it('needs the full suite after a conflict, or when main changed a file the branch changes', () => {
    expect(checksAfterUpdate({ conflicts: 1, incoming: [], own: ['src/a.ts'] })).toBe('full')
    expect(checksAfterUpdate({ conflicts: 0, incoming: ['src/a.ts'], own: ['src/a.ts'] })).toBe('full')
  })
})

describe('bisecting a failing batch', () => {
  it('finds the first branch that breaks the suite and how many before it pass', async () => {
    const runs: number[] = []
    // Branch 5 of 8 breaks it.
    const result = await bisectBatch(8, async (prefix) => {
      runs.push(prefix)
      return prefix < 5
    })
    expect(result).toEqual({ culprit: 4, passing: 4 })
    expect(runs.length).toBeLessThanOrEqual(3)
  })

  it('blames the first branch without a passing prefix, and the only one in a batch of one', async () => {
    expect(await bisectBatch(3, async () => false)).toEqual({ culprit: 0, passing: 0 })
    expect(await bisectBatch(1, async () => true)).toEqual({ culprit: 0, passing: 0 })
    expect(await bisectBatch(3, async (prefix) => prefix < 3)).toEqual({ culprit: 2, passing: 2 })
  })
})

describe('the full-suite choice in Settings', () => {
  it('lists each place once, marks the one that applies by default, and explains the shown one', () => {
    const status = { fullSuite: { chosen: null, repository: 'auto' as const, place: 'auto' as const } }
    const en = fullSuiteChoices(status, (key, values) => translate('en', key, values))
    expect(en.choices.map((choice) => [choice.label, choice.tag ?? null, choice.value])).toEqual([
      ['On this host', null, 'local'],
      ['On CI', null, 'ci'],
      ['Automatic', 'From ramu.json', null],
    ])
    expect(en.choices.find((choice) => choice.selected)?.place).toBe('auto')
    expect(en.help).toBe('On CI while this host is busy, here otherwise.')
    // The description follows the place being picked, before the host answers.
    expect(fullSuiteChoices(status, (key, values) => translate('en', key, values), 'ci').help).toBe(
      'Ramu pushes the batch to a temporary branch and waits for its CI checks.',
    )
    const id = fullSuiteChoices({ fullSuite: { chosen: 'ci', repository: null, place: 'ci' } }, (key, values) =>
      translate('id', key, values),
    )
    expect(id.choices.map((choice) => [choice.label, choice.tag ?? null])).toEqual([
      ['Di host ini', 'Bawaan'],
      ['Di CI', null],
      ['Otomatis', null],
    ])
    expect(id.choices[1]!.selected).toBe(true)
  })
})
