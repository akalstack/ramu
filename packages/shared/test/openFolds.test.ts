import { expect, it } from 'vitest'
import { foldAll, keepsOpen, OpenMemory, turnFoldStep } from '../src/chat/openFolds'

it('keeps a fold Ramu would close open while the person has something open inside it, until they close it', () => {
  const memory = new OpenMemory([['tool:edit', true]])
  expect(keepsOpen(memory, 'summary:a', ['tool:read', 'tool:edit'])).toBe(true)
  expect(keepsOpen(memory, 'summary:a', ['tool:read'])).toBe(false)
  memory.set('summary:a', false)
  expect(keepsOpen(memory, 'summary:a', ['tool:edit'])).toBe(false)
  expect(keepsOpen(null, 'summary:a', ['tool:edit'])).toBe(false)
})

it('tells rows when a disclosure changes, and only then', () => {
  const memory = new OpenMemory()
  let heard = 0
  const stop = memory.subscribe(() => heard++)
  memory.set('tool:edit', true)
  memory.set('tool:edit', true)
  foldAll(memory, ['tool:edit', 'tool:never'])
  expect(memory.get('tool:edit')).toBe(false)
  expect(memory.has('tool:never')).toBe(false)
  expect(heard).toBe(2)
  stop()
  memory.set('tool:edit', true)
  expect(heard).toBe(2)
})

it('folds the turn before a new one and opens a running turn that stops', () => {
  expect(turnFoldStep({ key: 'a', state: 'done' }, { key: 'b', state: 'running' })).toEqual({ fold: 'a' })
  expect(turnFoldStep({ key: 'a', state: 'running' }, { key: 'a', state: 'stopped' })).toEqual({ open: 'a' })
  expect(turnFoldStep({ key: 'a', state: 'running' }, { key: 'a', state: 'done' })).toBeNull()
  expect(turnFoldStep({ key: 'a', state: 'stopped' }, { key: 'a', state: 'stopped' })).toBeNull()
  expect(turnFoldStep(undefined, { key: 'a', state: 'stopped' })).toBeNull()
})
