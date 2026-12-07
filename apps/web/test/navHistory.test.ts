import { expect, it } from 'vitest'
import { createNavHistory, sameLocation, type NavLocation } from '../src/navigation/history'

const needsYou: NavLocation = { host: 'h', sidebar: 'needs-you', taskId: null, topicId: null }
const fromNeedsYou: NavLocation = { host: 'h', sidebar: 'needs-you', taskId: 'a', topicId: null }
const topic: NavLocation = { host: 'h', sidebar: 'ramu', taskId: null, topicId: 'topic' }
const fromTopic: NavLocation = { host: 'h', sidebar: 'ramu', taskId: 'b', topicId: 'topic' }
const threads: NavLocation = { host: 'h', sidebar: 'projects', taskId: 'c', topicId: null }

it('goes back and forward through what was shown, and a new place drops what Forward held', () => {
  const history = createNavHistory()
  for (const location of [needsYou, fromNeedsYou, topic, fromTopic]) history.record(location)
  expect(history.back()).toBe(topic)
  // Applying a location records it again; that is not a new step.
  history.record(topic)
  expect(history.back()).toBe(fromNeedsYou)
  expect(history.forward()).toBe(topic)
  history.record(threads)
  expect(history.forward()).toBeNull()
  expect(history.back()).toBe(topic)
})

it('skips places that can no longer be opened, such as a deleted thread', () => {
  const history = createNavHistory()
  for (const location of [needsYou, fromNeedsYou, threads]) history.record(location)
  expect(history.back((location) => location.taskId === null)).toBe(needsYou)
  expect(history.back()).toBeNull()
})

it("counts a workspace tool as Threads' own place, and another chat in Ramu as a new one", () => {
  expect(sameLocation(threads, { ...threads, sidebar: 'explorer' })).toBe(true)
  expect(sameLocation(threads, { ...threads, sidebar: 'work' })).toBe(false)
  expect(sameLocation(topic, { ...topic, topicId: null })).toBe(false)
  expect(sameLocation(needsYou, { ...needsYou, topicId: 'other' })).toBe(true)
  expect(sameLocation(fromTopic, { ...fromTopic, host: 'other' })).toBe(false)
})
