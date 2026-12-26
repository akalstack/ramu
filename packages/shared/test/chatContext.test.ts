import { expect, it } from 'vitest'
import { contextLabel, toggleContext, type ChatContextItem } from '../src/chat/chatContext'

const ramu: ChatContextItem = { kind: 'repository', id: 'r1' }
const notes: ChatContextItem = { kind: 'folder', path: '/Users/a/Notes' }

it('adds an item and takes it out again', () => {
  expect(toggleContext([ramu], notes)).toEqual([ramu, notes])
  expect(toggleContext([ramu, notes], { ...notes })).toEqual([ramu])
})

it('names the first item and counts the rest, leaving out a repository that is gone', () => {
  const repositories = [{ id: 'r1', name: 'ramu' }]
  expect(contextLabel([], repositories)).toBe('')
  expect(contextLabel([notes], repositories)).toBe('Notes')
  expect(contextLabel([ramu, notes], repositories)).toBe('ramu +1')
  expect(contextLabel([{ kind: 'repository', id: 'gone' }, notes], repositories)).toBe('Notes')
})
