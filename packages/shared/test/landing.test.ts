import { describe, expect, it } from 'vitest'
import {
  bisectBatch,
  checksAfterUpdate,
  ciRunsOnPush,
  fullSuiteChoices,
  fullSuiteRunsOn,
  relatedTestRuns,
  workflowRunsOnPush,
} from '../src/landing'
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
    expect(en.help).toContain('When CI runs on main: the quick check and the tests for what changed run here')
    // The description follows the place being picked, before the host answers, and says when ramu.json overrides it.
    expect(fullSuiteChoices(status, (key, values) => translate('en', key, values), 'ci').help).toBe(
      'Ramu pushes the batch to a temporary branch and waits for its CI checks. The project’s ramu.json sets Automatic, which applies.',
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

describe('CI first', () => {
  const facts = { ci: true, pushes: true, loaded: false, ciOnMain: true, quickCheck: true }

  it('lands after the quick check when CI runs on main, so CI runs the full suite there', () => {
    expect(fullSuiteRunsOn('auto', facts)).toBe('after')
    expect(fullSuiteRunsOn('auto', { ...facts, loaded: true })).toBe('after')
  })

  it('keeps the earlier behaviour without CI on main or a quick check, and when a place was chosen', () => {
    expect(fullSuiteRunsOn('auto', { ...facts, ciOnMain: false })).toBe('local')
    expect(fullSuiteRunsOn('auto', { ...facts, quickCheck: false, loaded: true })).toBe('ci')
    expect(fullSuiteRunsOn('local', facts)).toBe('local')
    expect(fullSuiteRunsOn('ci', facts)).toBe('ci')
    expect(fullSuiteRunsOn('auto', { ...facts, pushes: false })).toBe('local')
  })
})

describe('whether CI runs on a push to main', () => {
  it('reads GitHub workflow triggers in their short and long forms', () => {
    expect(workflowRunsOnPush('on: push\njobs: {}', 'main')).toBe(true)
    expect(workflowRunsOnPush('on: [push, pull_request]', 'main')).toBe(true)
    expect(workflowRunsOnPush('on: pull_request', 'main')).toBe(false)
    expect(workflowRunsOnPush('on:\n  push:\n  pull_request:\njobs:\n  a: {}', 'main')).toBe(true)
    expect(workflowRunsOnPush('on:\n  pull_request:\n  workflow_dispatch:', 'main')).toBe(false)
  })

  it('follows branch filters, ignores and tag-only pushes', () => {
    expect(workflowRunsOnPush('on:\n  push:\n    branches: [main]', 'main')).toBe(true)
    expect(workflowRunsOnPush('on:\n  push:\n    branches:\n      - release/**', 'main')).toBe(false)
    expect(workflowRunsOnPush('on:\n  push:\n    branches:\n      - "**"', 'main')).toBe(true)
    expect(workflowRunsOnPush('on:\n  push:\n    branches-ignore: [main]', 'main')).toBe(false)
    expect(workflowRunsOnPush("on:\n  push:\n    tags: ['v*']", 'main')).toBe(false)
  })

  it('reads each host’s configuration', () => {
    expect(ciRunsOnPush([{ path: '.github/workflows/ci.yml', text: 'on:\n  push:\n' }], 'main')).toBe(true)
    expect(ciRunsOnPush([{ path: '.github/workflows/release.yml', text: 'on:\n  release:\n' }], 'main')).toBe(false)
    expect(ciRunsOnPush([{ path: '.gitlab-ci.yml', text: 'test:\n  script: make' }], 'main')).toBe(true)
    expect(ciRunsOnPush([{ path: 'azure-pipelines.yml', text: 'trigger: none\n' }], 'main')).toBe(false)
    expect(
      ciRunsOnPush([{ path: 'bitbucket-pipelines.yml', text: 'pipelines:\n  branches:\n    main:\n' }], 'main'),
    ).toBe(true)
  })
})

describe('the tests related to a batch', () => {
  it('runs each changed package’s vitest or jest on what changed since main, and leaves node --test to CI', () => {
    expect(
      relatedTestRuns({
        changed: [
          'apps/server/src/a.ts',
          'apps/server/src/b.ts',
          'apps/web/src/c.tsx',
          'apps/mobile/x.ts',
          'README.md',
        ],
        packages: [
          { dir: '', test: 'pnpm -r test' },
          { dir: 'apps/server', test: 'vitest run' },
          { dir: 'apps/web', test: 'jest' },
          { dir: 'apps/mobile', test: 'node --test test/*.test.mjs' },
        ],
        base: 'abc123',
        packageManager: 'pnpm',
      }),
    ).toEqual([
      { dir: 'apps/server', command: 'pnpm exec vitest run --changed abc123 --passWithNoTests' },
      { dir: 'apps/web', command: 'pnpm exec jest --changedSince=abc123 --passWithNoTests' },
    ])
  })
})
