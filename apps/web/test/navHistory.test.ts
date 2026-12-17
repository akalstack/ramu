import { expect, it } from 'vitest'
import { createNavHistory, sameLocation, type NavLocation } from '../src/navigation/history'

const needsYou: NavLocation = { host: 'h', sidebar: 'needs-you', taskId: null }
const fromNeedsYou: NavLocation = { host: 'h', sidebar: 'needs-you', taskId: 'a' }
const pulls: NavLocation = { host: 'h', sidebar: 'pulls', taskId: null }
const fromThreads: NavLocation = { host: 'h', sidebar: 'projects', taskId: 'b' }
const threads: NavLocation = { host: 'h', sidebar: 'projects', taskId: 'c' }

it('goes back and forward through what was shown, and a new place drops what Forward held', () => {
  const history = createNavHistory()
  for (const location of [needsYou, fromNeedsYou, pulls, fromThreads]) history.record(location)
  expect(history.back()).toBe(pulls)
  // Applying a location records it again; that is not a new step.
  history.record(pulls)
  expect(history.back()).toBe(fromNeedsYou)
  expect(history.forward()).toBe(pulls)
  history.record(threads)
  expect(history.forward()).toBeNull()
  expect(history.back()).toBe(pulls)
})

it('skips places that can no longer be opened, such as a deleted thread', () => {
  const history = createNavHistory()
  for (const location of [needsYou, fromNeedsYou, threads]) history.record(location)
  expect(history.back((location) => location.taskId === null)).toBe(needsYou)
  expect(history.back()).toBeNull()
})

it("counts a workspace tool as Threads' own place, and the overview or another host as a new one", () => {
  expect(sameLocation(threads, { ...threads, sidebar: 'explorer' })).toBe(true)
  expect(sameLocation(threads, { ...threads, sidebar: 'work' })).toBe(false)
  expect(sameLocation(threads, { ...threads, host: 'other' })).toBe(false)
})

it('says whether Back and Forward have somewhere to go', () => {
  const history = createNavHistory()
  history.record({ host: 'a', sidebar: 'projects', taskId: null })
  expect(history.can(-1)).toBe(false)
  history.record({ host: 'a', sidebar: 'pulls', taskId: null })
  expect([history.can(-1), history.can(1)]).toEqual([true, false])
  history.back()
  expect([history.can(-1), history.can(1)]).toEqual([false, true])
})
