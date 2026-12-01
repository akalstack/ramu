import { expect, it } from 'vitest'
import { goalLimitNotice } from '../src/types/goal'

it('tells only a goal stopped at its limit how to carry on, with limits that leave it room', () => {
  expect(goalLimitNotice(null, { maxTurns: 10 })).toBeNull()
  expect(goalLimitNotice({ status: 'active', turns: 10 }, { maxTurns: 10 })).toBeNull()
  expect(goalLimitNotice({ status: 'turn-limit', turns: 10 }, { maxTurns: 10 })).toEqual({
    turns: 10,
    more: 10,
    raise: [20, 50, 100],
  })
  // The goal's own limit decides how many turns Continue gives it.
  expect(goalLimitNotice({ status: 'turn-limit', turns: 100, maxTurns: 100 }, { maxTurns: 10 })).toEqual({
    turns: 100,
    more: 100,
    raise: [],
  })
})
