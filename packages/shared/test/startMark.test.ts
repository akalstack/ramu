import { expect, it } from 'vitest'
import { startMark } from '../src/startMark'

it("shows Ramu in its own chat and in a thread with no project, and a project's own mark in one", () => {
  expect(startMark({ kind: 'chat', topic: null })).toEqual({ kind: 'ramu' })
  expect(startMark({ kind: 'thread', project: null })).toEqual({ kind: 'ramu' })
  expect(startMark({ kind: 'thread', project: { name: 'ramu' } })).toEqual({ kind: 'initial', letter: 'R' })
  expect(startMark({ kind: 'thread', project: { name: '.dotfiles' } })).toEqual({ kind: 'initial', letter: 'D' })
  expect(startMark({ kind: 'thread', project: { name: 'élan' } })).toEqual({ kind: 'initial', letter: 'É' })
  expect(startMark({ kind: 'thread', project: { name: '---' } })).toEqual({ kind: 'folder' })
})

it("shows a topic's emoji, or its # when it has none", () => {
  expect(startMark({ kind: 'chat', topic: { icon: '🚀' } })).toEqual({ kind: 'topic', icon: '🚀' })
  expect(startMark({ kind: 'chat', topic: { icon: ' ' } })).toEqual({ kind: 'topic', icon: null })
  expect(startMark({ kind: 'chat', topic: {} })).toEqual({ kind: 'topic', icon: null })
})
