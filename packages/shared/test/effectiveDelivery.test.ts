import { describe, expect, it } from 'vitest'
import { translate } from '../src/i18n'
import {
  askedDelivery,
  askedDeliveryNote,
  deliverySummary,
  effectiveDelivery,
  repositoryDeliveryLimit,
  shipOptionRow,
  shipOptions,
  type DeliveryMode,
  type FinishLine,
  type RepositoryDelivery,
} from '../src/ship'

const en = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
const id = (key: string, values?: Record<string, string | number>) => translate('id', key, values)
const deliver = (chosen: FinishLine | null, repositories: RepositoryDelivery[] = [], push = false) =>
  effectiveDelivery({ chosen, push, repositories })

describe('the delivery that applies', () => {
  it('takes ramu.json over the person’s choice, the choice where it is silent, then a pull request', () => {
    expect(deliver(null)).toMatchObject({ mode: 'pr', finishLine: 'pull-request', source: 'default' })
    expect(deliver('review')).toMatchObject({ mode: 'pr', finishLine: 'review', source: 'you', overridden: false })
    expect(deliver('main', [], true)).toMatchObject({ mode: 'push', source: 'you' })
    expect(deliver('main', [], false)).toMatchObject({ mode: 'merge', source: 'you' })
    // The committed value wins whether it is more careful than the choice or less.
    expect(deliver('review', [{ mode: 'push' }])).toMatchObject({
      mode: 'push',
      finishLine: 'main',
      source: 'ramu.json',
      overridden: true,
      chosen: { mode: 'pr', finishLine: 'review' },
    })
    expect(deliver('main', [{ mode: 'pr' }], true)).toMatchObject({
      mode: 'pr',
      finishLine: 'pull-request',
      source: 'ramu.json',
      overridden: true,
    })
    expect(deliver('main', [{ finishLine: 'live' }])).toMatchObject({ mode: 'pr', finishLine: 'live' })
  })

  it('combines ramu.json’s mode and finish line, and lets it keep pushing with a person', () => {
    expect(deliver(null, [{ mode: 'push', finishLine: 'review' }])).toMatchObject({ mode: 'pr', finishLine: 'review' })
    expect(deliver('merged', [{ mode: 'pr' }])).toMatchObject({ mode: 'pr', finishLine: 'merged', overridden: false })
    expect(deliver(null, [{ mode: 'push', push: false }])).toMatchObject({ mode: 'merge', finishLine: 'main' })
    expect(deliver('main', [{ push: false }], true)).toMatchObject({ mode: 'merge', overridden: true })
    // Turning pushing off says nothing about how work is delivered otherwise.
    expect(deliver(null, [{ push: false }])).toMatchObject({ mode: 'pr', source: 'default' })
  })

  it('takes the most careful of what a project’s repositories set; a silent one sets nothing', () => {
    expect(repositoryDeliveryLimit([{ mode: 'push' }, { mode: 'merge' }, {}]).mode).toBe('merge')
    expect(repositoryDeliveryLimit([{ mode: 'push' }, { finishLine: 'merged' }])).toEqual({
      mode: 'pr',
      finishLine: 'merged',
    })
    expect(deliver(null, [{ mode: 'push' }, { mode: 'pr' }])).toMatchObject({ mode: 'pr' })
    expect(deliver('review', [{ mode: 'push' }, {}])).toMatchObject({ mode: 'push', source: 'ramu.json' })
  })

  it('says where it comes from, and when ramu.json overrides the choice', () => {
    expect(deliverySummary(deliver('review'), en)).toMatchObject({
      text: 'Approved pull request (you merge) · Set by you',
      overridden: null,
    })
    const summary = deliverySummary(deliver('review', [{ mode: 'push' }]), en)
    expect(summary.text).toBe('Land on main and push · From ramu.json')
    expect(summary.overridden).toBe(
      'You chose Approved pull request (you merge), but the project’s ramu.json sets Land on main and push, which applies.',
    )
    expect(deliverySummary(deliver('review', [{ mode: 'push' }]), id).overridden).not.toContain('You chose')
  })

  it('never lets ramu.json grant a permission, and says when it turned off the person’s', () => {
    expect(shipOptions({ autoMerge: false }, { autoMerge: false }).autoMerge).toBe(false)
    expect(shipOptions({ autoMerge: true }, { autoMerge: true }).autoMerge).toBe(false)
    const status = {
      options: shipOptions({}, { autoMerge: true }),
      forbidden: ['autoMerge' as const],
      deployedOnce: false,
      sources: {
        finishLine: 'default' as const,
        options: {
          autoShip: 'default' as const,
          sendReplies: 'default' as const,
          autoMerge: 'ramu.json' as const,
          push: 'default' as const,
          autoDeploy: 'default' as const,
          archive: 'default' as const,
        },
        limits: { maxCiFixes: 'default' as const, maxReviewRounds: 'default' as const },
        fullSuite: 'default' as const,
        preLandReview: 'default' as const,
        overridden: { finishLine: false, fullSuite: false, options: ['autoMerge' as const] },
      },
    }
    expect(shipOptionRow(status, 'autoMerge', en)).toMatchObject({ on: false, locked: true, source: 'From ramu.json' })
    expect(shipOptionRow(status, 'autoMerge', en).help).toContain('You turned this on')
  })
})

describe('a delivery asked with a mode', () => {
  const effective = (chosen: FinishLine | null, repositories: RepositoryDelivery[] = [], push = false) =>
    deliver(chosen, repositories, push)

  it('never lets an agent’s mode change what applies', () => {
    const approved = effective('review')
    expect(askedDelivery(approved, 'push', false)).toEqual({ mode: 'pr', finishLine: 'review', heldBy: 'you' })
    expect(askedDelivery(approved, 'pr', false)).toEqual({ mode: 'pr', finishLine: 'review', heldBy: null })
    const pushing = effective(null, [{ mode: 'push' }])
    expect(askedDelivery(pushing, 'pr', false)).toEqual({ mode: 'push', finishLine: 'main', heldBy: 'ramu.json' })
    expect(askedDelivery(effective(null), 'push', false)).toEqual({
      mode: 'pr',
      finishLine: 'pull-request',
      heldBy: 'default',
    })
    expect(askedDelivery(effective('main', [{ mode: 'merge' }], true), 'push', false).heldBy).toBe('ramu.json')
  })

  it('lets the person’s own Deliver go another way, never less carefully than ramu.json sets', () => {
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
      expect(askedDeliveryNote(asked, 'pr', 'ramu.json')).toContain('ramu.json sets how it delivers')
    }
    expect(askedDeliveryNote('push', 'pr', 'you')).toContain('the person set how this project delivers')
  })
})
