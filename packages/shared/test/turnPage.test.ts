import { expect, it } from 'vitest'
import { turnPageStart } from '../src/chat/turnPage'

const turns = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `turn:${from + i}`)

it('opens a long thread on its latest turns', () => {
  expect(turnPageStart(turns(1, 50), 20, undefined)).toBe(30)
  expect(turnPageStart(turns(1, 5), 20, undefined)).toBe(0)
})

it('keeps the turn the page starts at as newer turns arrive', () => {
  expect(turnPageStart(turns(1, 51), 20, 'turn:31')).toBe(30)
  expect(turnPageStart(turns(1, 21), 20, 'turn:1')).toBe(0)
})

it('still starts there when earlier history is read in above it', () => {
  expect(turnPageStart(turns(1, 60), 20, 'turn:31')).toBe(30)
  expect(turnPageStart(turns(1, 60), 20, 'turn:58')).toBe(40)
})

it('starts earlier when earlier turns are asked for', () => {
  expect(turnPageStart(turns(1, 51), 41, 'turn:31')).toBe(10)
})

it('goes back to the latest turns when that turn is gone', () => {
  expect(turnPageStart(turns(1, 30), 20, 'turn:40')).toBe(10)
  expect(turnPageStart([], 20, 'turn:40')).toBe(0)
})
