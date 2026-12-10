import { expect, it } from 'vitest'
import { trackingMoves } from '../src/gitTracking'

it('offers a pull for incoming commits and a push for outgoing ones, in sync order', () => {
  expect(trackingMoves({ upstream: 'origin/main', ahead: 2, behind: 1 })).toEqual([
    { kind: 'pull', count: 1, label: 'Pull 1 commit' },
    { kind: 'push', count: 2, label: 'Push {0} commits' },
  ])
})

it('leaves out a direction with nothing to move', () => {
  expect(trackingMoves({ upstream: 'origin/main', ahead: 3, behind: 0 })).toEqual([
    { kind: 'push', count: 3, label: 'Push {0} commits' },
  ])
  expect(trackingMoves({ upstream: 'origin/main', ahead: 0, behind: 0 })).toEqual([])
})

it('has nothing to move without an upstream', () => {
  expect(trackingMoves({ upstream: null, ahead: 2, behind: 2 })).toEqual([])
})
