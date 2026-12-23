import { expect, it } from 'vitest'
import { keepsOpen, openByAnyName, OpenMemories, OpenMemory, turnFoldStep } from '../src/chat/openFolds'

it('keeps a fold Ramu would close open while the person has something open inside it, until they close it', () => {
  const memory = new OpenMemory([['tool:edit', true]])
  expect(keepsOpen(memory, ['summary:a'], ['tool:read', 'tool:edit'])).toBe(true)
  expect(keepsOpen(memory, ['summary:a'], ['tool:read'])).toBe(false)
  memory.set('summary:a', false)
  expect(keepsOpen(memory, ['summary:a'], ['tool:edit'])).toBe(false)
  expect(keepsOpen(null, ['summary:a'], ['tool:edit'])).toBe(false)
})

it('looks inside a group for what is open only while the group is not closed', () => {
  const memory = new OpenMemory([['tool:edit', true]])
  const group = { names: ['tools:read', 'tools:edit'], inside: ['tool:read', 'tool:edit'] }
  expect(keepsOpen(memory, ['summary:a'], [group])).toBe(true)
  memory.set(group.names, false)
  expect(keepsOpen(memory, ['summary:a'], [group])).toBe(false)
  expect(openByAnyName(memory, ['tools:new', 'tools:edit'])).toBe(false)
  expect(openByAnyName(memory, ['tools:new'])).toBeUndefined()
})

it('tells rows when a disclosure changes, and only then', () => {
  const memory = new OpenMemory()
  let heard = 0
  const stop = memory.subscribe(() => heard++)
  memory.set('tool:edit', true)
  memory.set('tool:edit', true)
  memory.foldOwn()
  expect(heard).toBe(1)
  stop()
  memory.set('tool:edit', false)
  expect(heard).toBe(1)
})

it('opens and folds by itself only what the person never touched', () => {
  const memory = new OpenMemory([
    ['closed', false],
    ['open', true],
  ])
  for (const key of ['closed', 'open', 'untouched']) memory.openByItself(key)
  expect(memory.get('closed')).toBe(false)
  expect(memory.get('untouched')).toBe(true)
  expect(memory.has('untouched')).toBe(false)
  memory.foldOwn()
  expect(memory.get('untouched')).toBeUndefined()
  expect(memory.get('open')).toBe(true)
})

it('moves the folds on when a turn starts or stops', () => {
  expect(turnFoldStep({ key: 'a', state: 'done' }, { key: 'b', state: 'running' })).toBe('fold')
  expect(turnFoldStep({ key: 'a', state: 'running' }, { key: 'a', state: 'stopped' })).toBe('open')
  expect(turnFoldStep({ key: 'a', state: 'running' }, { key: 'a', state: 'done' })).toBeNull()
  expect(turnFoldStep({ key: 'a', state: 'stopped' }, { key: 'a', state: 'stopped' })).toBeNull()
  expect(turnFoldStep(undefined, { key: 'a', state: 'stopped' })).toBeNull()
})

it('keeps what the person opened and closed through a restart, and not what Ramu opened', () => {
  let text: string | null = null
  const storage = { read: () => text, write: (value: string) => void (text = value) }
  const before = new OpenMemories(storage)
  before.of('one').set('tool:a', true)
  before.of('one').set('summary:a', false)
  before.of('one').openByItself('summary:b')
  before.of('two').set('tool:a', false)
  const after = new OpenMemories(storage)
  expect(after.of('one').get('tool:a')).toBe(true)
  expect(after.of('one').get('summary:a')).toBe(false)
  expect(after.of('one').get('summary:b')).toBeUndefined()
  expect(after.of('two').get('tool:a')).toBe(false)
  text = 'damaged'
  expect(new OpenMemories(storage).of('one').get('tool:a')).toBeUndefined()
})

it('saves a bounded amount, the threads used longest ago going first', () => {
  let text = ''
  const storage = { read: () => text || null, write: (value: string) => void (text = value) }
  const memories = new OpenMemories(storage)
  for (let thread = 0; thread < 60; thread++)
    memories.of(`thread-${thread}`).set(
      Array.from({ length: 50 }, (_, call) => `tool:call-number-${call}`),
      true,
    )
  expect(text.length).toBeLessThanOrEqual(48_000)
  const after = new OpenMemories(storage)
  expect(after.of('thread-59').get('tool:call-number-0')).toBe(true)
  expect(after.of('thread-0').get('tool:call-number-0')).toBeUndefined()
})
