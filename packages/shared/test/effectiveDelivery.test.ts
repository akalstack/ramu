import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import {
  askedDelivery,
  askedDeliveryNote,
  deliverySummary,
  effectiveDelivery,
  reachableFinishLines,
  repositoryDeliveryLimit,
  repositoryRuleRows,
  type DeliveryMode,
  type FinishLine,
  type RepositoryDelivery,
} from '../src/ship'

const en = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
const id = (key: string, values?: Record<string, string | number>) => translate('id', key, values)
const deliver = (chosen: FinishLine | null, repositories: RepositoryDelivery[] = [], push = false) =>
  effectiveDelivery({ chosen, push, repositories })

describe('the delivery that applies', () => {
  it('with no choice, delivers as before: the committed deliver.mode, else a pull request', () => {
    expect(deliver(null)).toMatchObject({ mode: 'pr', finishLine: 'pull-request', source: 'default', held: false })
    expect(deliver(null, [{ mode: 'push' }])).toMatchObject({ mode: 'push', finishLine: 'main', source: 'ramu.json' })
    expect(deliver(null, [{ mode: 'merge' }])).toMatchObject({ mode: 'merge', finishLine: 'main', source: 'ramu.json' })
    expect(deliver(null, [{ mode: 'pr' }])).toMatchObject({
      mode: 'pr',
      finishLine: 'pull-request',
      source: 'ramu.json',
    })
    // A committed finish line before main, or pushing kept with a person, holds the committed mode back.
    expect(deliver(null, [{ mode: 'push', finishLine: 'review' }])).toMatchObject({ mode: 'pr', source: 'ramu.json' })
    expect(deliver(null, [{ mode: 'push', push: false }])).toMatchObject({ mode: 'merge', finishLine: 'main' })
    // Limits without a mode say nothing about landing on main, so the default pull request stays.
    expect(deliver(null, [{ push: false }])).toMatchObject({ mode: 'pr', source: 'default' })
  })

  it('follows the person’s choice when ramu.json allows it', () => {
    expect(deliver('review', [])).toMatchObject({ mode: 'pr', finishLine: 'review', source: 'you', held: false })
    expect(deliver('main', [], true)).toMatchObject({ mode: 'push', finishLine: 'main', source: 'you' })
    expect(deliver('main', [], false)).toMatchObject({ mode: 'merge', finishLine: 'main', source: 'you' })
    expect(deliver('live', [{ mode: 'push' }])).toMatchObject({ mode: 'pr', finishLine: 'live', source: 'you' })
  })

  it('a choice stricter than ramu.json wins: an approved pull request in a repository that pushes', () => {
    const delivery = deliver('review', [{ mode: 'push' }])
    expect(delivery).toMatchObject({ mode: 'pr', finishLine: 'review', source: 'you', held: false })
    expect(deliverySummary(delivery, en)).toMatchObject({
      text: 'Approved pull request (you merge) · Set by you',
      held: null,
    })
    expect(deliver('main', [{ mode: 'push' }], false)).toMatchObject({ mode: 'merge', source: 'you', held: false })
  })

  it('a choice looser than ramu.json is held to it, and says so', () => {
    expect(deliver('main', [{ mode: 'pr' }], true)).toMatchObject({
      mode: 'pr',
      finishLine: 'pull-request',
      source: 'ramu.json',
      held: true,
      chosen: { mode: 'push', finishLine: 'main' },
    })
    expect(deliver('main', [{ mode: 'merge' }], true)).toMatchObject({ mode: 'merge', source: 'ramu.json', held: true })
    expect(deliver('main', [{ push: false }], true)).toMatchObject({ mode: 'merge', held: true })
    expect(deliver('live', [{ finishLine: 'review' }])).toMatchObject({ mode: 'pr', finishLine: 'review', held: true })
    // `main` sits before production, so a limit at main lands there instead of deploying.
    expect(deliver('live', [{ finishLine: 'main' }], true)).toMatchObject({
      mode: 'push',
      finishLine: 'main',
      held: true,
    })
    const summary = deliverySummary(deliver('main', [{ mode: 'pr' }], true), en)
    expect(summary.text).toBe('Pull request (you merge) · From ramu.json')
    expect(summary.held).toBe(
      'You chose Land on main and push. This repository’s ramu.json allows only Pull request (you merge), so that is what happens.',
    )
    expect(deliverySummary(deliver('main', [{ mode: 'pr' }], true), id).held).not.toContain('You chose')
  })

  it('takes the most careful repository of a project with several', () => {
    expect(repositoryDeliveryLimit([{ mode: 'push' }, { mode: 'merge' }, {}])).toEqual({
      mode: 'merge',
      finishLine: null,
    })
    expect(repositoryDeliveryLimit([{ mode: 'push' }, { finishLine: 'merged' }])).toEqual({
      mode: 'pr',
      finishLine: 'merged',
    })
    expect(deliver(null, [{ mode: 'push' }, { mode: 'pr' }])).toMatchObject({ mode: 'pr', source: 'ramu.json' })
    expect(deliver('main', [{ mode: 'push' }, {}], true)).toMatchObject({ mode: 'push', source: 'you' })
    expect(deliver('main', [{ mode: 'push' }, { push: false }], true)).toMatchObject({ mode: 'merge', held: true })
  })
})

describe('a delivery asked with a mode', () => {
  const effective = (chosen: FinishLine | null, repositories: RepositoryDelivery[] = [], push = false) =>
    deliver(chosen, repositories, push)

  it('lets an agent go only more carefully than what applies', () => {
    const approved = effective('review', [{ mode: 'push' }])
    expect(askedDelivery(approved, 'push', false)).toEqual({ mode: 'pr', finishLine: 'review', heldBy: 'you' })
    expect(askedDelivery(approved, 'pr', false)).toEqual({ mode: 'pr', finishLine: 'review', heldBy: null })
    const pushing = effective(null, [{ mode: 'push' }])
    expect(askedDelivery(pushing, 'merge', false)).toEqual({ mode: 'merge', finishLine: 'main', heldBy: null })
    expect(askedDelivery(pushing, 'pr', false)).toEqual({ mode: 'pr', finishLine: 'pull-request', heldBy: null })
    expect(askedDelivery(effective(null), 'push', false)).toEqual({
      mode: 'pr',
      finishLine: 'pull-request',
      heldBy: 'default',
    })
    expect(askedDelivery(effective('main', [{ mode: 'merge' }], true), 'push', false).heldBy).toBe('ramu.json')
  })

  it('lets the person’s own Deliver go past their choice, never past ramu.json', () => {
    const approved = effective('review', [{ mode: 'push' }])
    expect(askedDelivery(approved, 'push', true)).toEqual({ mode: 'push', finishLine: 'main', heldBy: null })
    expect(askedDelivery(effective('review', [{ mode: 'pr' }]), 'push', true)).toEqual({
      mode: 'pr',
      finishLine: 'review',
      heldBy: 'ramu.json',
    })
    expect(askedDelivery(effective(null, [{ push: false }]), 'push', true).mode).toBe('merge')
  })

  it('tells the agent what applied and why', () => {
    const modes: DeliveryMode[] = ['merge', 'push']
    for (const asked of modes) {
      expect(askedDeliveryNote(asked, 'pr', 'you')).toContain(`Asked for mode ${asked}, delivered as pr`)
      expect(askedDeliveryNote(asked, 'pr', 'ramu.json')).toContain('ramu.json does not allow it')
    }
    expect(askedDeliveryNote('push', 'pr', 'you')).toContain('the person chose a more careful delivery')
  })
})

describe('the delivery settings screen', () => {
  const status = (repositories: RepositoryDelivery[], chosen: FinishLine | null = null) => {
    const delivery = deliver(chosen, repositories, true)
    return {
      delivery,
      repositoryLimit: delivery.repository.finishLine,
      limits: { maxCiFixes: 2, maxReviewRounds: 5 },
      sources: {
        finishLine: delivery.source,
        options: {
          autoShip: 'you',
          sendReplies: 'default',
          autoMerge: 'default',
          push: 'default',
          autoDeploy: 'default',
          archive: 'default',
        },
        limits: { maxCiFixes: 'ramu.json', maxReviewRounds: 'default' },
        fullSuite: 'default',
        preLandReview: 'default',
      } as const,
      repository: {
        mode: repositories.find((entry) => entry.mode)?.mode ?? null,
        checks: ['pnpm check'],
        checksFrom: 'deliver' as const,
        checksSkipped: false,
        autoFix: false,
        stages: [{ target: 'vercel', env: 'production', approve: true }],
      },
    }
  }

  it('offers no landing on main where ramu.json keeps delivery to pull requests', () => {
    expect(reachableFinishLines(status([{ mode: 'pr' }]))).not.toContain('main')
    expect(reachableFinishLines(status([{ mode: 'push' }]))).toContain('main')
    expect(reachableFinishLines({ repositoryLimit: null })).toContain('main')
  })

  it('lists what only ramu.json sets, with where each value comes from', () => {
    const landing = repositoryRuleRows(status([{ mode: 'push' }]), en)
    expect(landing.map((row) => row.key)).toEqual(['mode', 'checks', 'autoFix', 'stages'])
    expect(landing.find((row) => row.key === 'mode')).toMatchObject({
      value: 'Lands on main and pushes',
      source: 'From ramu.json',
    })
    expect(landing.find((row) => row.key === 'stages')?.value).toBe('vercel · production (asks first)')
    const reviewing = repositoryRuleRows(status([{ mode: 'push' }], 'review'), en)
    expect(reviewing.map((row) => row.key)).toEqual(['mode', 'maxCiFixes', 'maxReviewRounds', 'stages'])
    expect(reviewing.find((row) => row.key === 'maxCiFixes')).toMatchObject({ value: '2', source: 'From ramu.json' })
    expect(reviewing.find((row) => row.key === 'maxReviewRounds')?.source).toBe('Default')
    expect(repositoryRuleRows({ limits: { maxCiFixes: 3, maxReviewRounds: 5 }, repositoryLimit: null }, en)).toEqual([])
  })

  it('is translated', () => {
    const rows = repositoryRuleRows(status([{ mode: 'push' }]), id)
    for (const row of rows)
      expect(row.title).not.toBe(
        repositoryRuleRows(status([{ mode: 'push' }]), en).find((r) => r.key === row.key)!.title,
      )
    expect(deliverySummary(deliver('review', [{ mode: 'push' }]), id).source).not.toBe('Set by you')
  })
})
