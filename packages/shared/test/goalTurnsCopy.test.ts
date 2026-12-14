import { expect, it } from 'vitest'
import { goalTurnsCopy } from '../src/types/goal'

const settings = { maxTurns: 10 }

it('counts the turns run and left against the limit in force', () => {
  expect(goalTurnsCopy({ status: 'active', turns: 3 }, settings)).toEqual({
    short: ['turn {0} of {1}', { 0: 3, 1: 10 }],
    long: ['{0} of {1} turns used · {2} left', { 0: 3, 1: 10, 2: 7 }],
  })
  // The goal's own limit comes first, and one lowered under the turns already run leaves none.
  expect(goalTurnsCopy({ status: 'paused', turns: 8, maxTurns: 5 }, settings).long?.[1]).toEqual({ 0: 8, 1: 5, 2: 0 })
})

it('says there is no limit, and keeps the header quiet before the first turn', () => {
  expect(goalTurnsCopy({ status: 'active', turns: 0, maxTurns: null }, settings)).toEqual({
    short: null,
    long: ['{0} turns used · no limit', { 0: 0 }],
  })
  expect(goalTurnsCopy({ status: 'active', turns: 1 }, { maxTurns: null }).long?.[0]).toBe('1 turn used · no limit')
})

it('says only how many turns a completed goal ran', () => {
  expect(goalTurnsCopy({ status: 'completed', turns: 4 }, settings)).toEqual({
    short: ['turn {0}', { 0: 4 }],
    long: ['{0} turns used', { 0: 4 }],
  })
  expect(goalTurnsCopy({ status: 'completed', turns: 0 }, settings)).toEqual({ short: null, long: null })
})
