import { expect, it } from 'vitest'
import { thoughtWorkRow } from '../src/chat/thoughtLine'
import { mergeThoughts, toolWorkRow, workRowIcon, workRowParts } from '../src/chat/workRow'

const say = (label: string) => label

it('gives a call the mark of its kind, a picture, Ramu or a failure', () => {
  expect(workRowIcon({ name: 'Bash', kind: 'execute' })).toBe('execute')
  expect(workRowIcon({ name: 'Read', kind: 'read' })).toBe('read')
  expect(workRowIcon({ name: 'Read', kind: 'read', image: true })).toBe('image')
  expect(workRowIcon({ name: 'generate_image', kind: 'other' })).toBe('image')
  expect(workRowIcon({ name: 'memory_save', kind: 'other', ramu: true })).toBe('ramu')
  expect(workRowIcon({ name: 'mcp__ramu__thread_message', kind: 'other', ramu: true })).toBe('message')
  expect(workRowIcon({ name: 'pull_request_open', kind: 'other', ramu: true })).toBe('pull-request')
  // Ramu's tool that looks at a picture is a picture, not Ramu's mark.
  expect(workRowIcon({ name: 'mcp__ramu__view_image', kind: 'other', ramu: true })).toBe('image')
})

it('keeps the tool mark and shimmers the words while a call runs', () => {
  const row = toolWorkRow({ name: 'Bash', kind: 'execute', title: 'Running pnpm test', running: true })
  expect(row).toEqual({ icon: 'execute', title: 'Running pnpm test', state: 'running', shimmer: true })
})

it('offers a running command the background as a tag, and only while it runs', () => {
  const running = { name: 'Bash', kind: 'execute' as const, title: 'Running pnpm test', running: true, movable: true }
  expect(toolWorkRow(running).tag).toEqual({ label: 'Run in background', action: 'background' })
  expect(toolWorkRow({ ...running, queued: true })).toMatchObject({ state: 'queued', shimmer: false })
  expect(toolWorkRow({ ...running, queued: true }).tag).toBeUndefined()
  expect(toolWorkRow({ ...running, running: false, ended: true }).tag).toBeUndefined()
})

it('says how a call that is not running stands', () => {
  const call = { name: 'Bash', kind: 'execute' as const, title: 'Ran pnpm test' }
  expect(toolWorkRow({ ...call, ended: true })).toMatchObject({ state: 'done', shimmer: false })
  expect(toolWorkRow({ ...call, pending: true })).toMatchObject({ state: 'pending', tag: { label: 'Pending' } })
  expect(toolWorkRow({ ...call, ended: false })).toMatchObject({ state: 'stopped', tag: { label: 'Stopped' } })
  expect(toolWorkRow({ ...call, failed: true, ended: true })).toMatchObject({
    state: 'failed',
    icon: 'execute',
    tag: { label: 'Failed' },
  })
  // "Couldn’t run …" says it in the title.
  expect(toolWorkRow({ ...call, failed: true, failureSaid: true }).tag).toBeUndefined()
})

it('reads a finished thought as one line: Thought and its first sentence', () => {
  const row = thoughtWorkRow('**Reading the config**. The loader reads `app.json` first.\n\nThen the env.', false, say)
  expect(row).toEqual({ icon: 'think', title: 'Thought · Reading the config.', state: 'done', shimmer: false })
  expect(thoughtWorkRow('', false, say).title).toBe('Thought')
  // No sentence end: the opening, cut at a word.
  const long = thoughtWorkRow(`${'word '.repeat(60)}`, false, say).title
  expect(long.endsWith('…')).toBe(true)
  expect(long.length).toBeLessThan(140)
})

it('reads a streaming thought as Thinking and the newest paragraph the agent has finished', () => {
  expect(thoughtWorkRow('Looking at the loader', true, say)).toMatchObject({ title: 'Thinking', shimmer: true })
  expect(thoughtWorkRow('Looking at the loader.\n\nNow the env', true, say).title).toBe(
    'Thinking · Looking at the loader.',
  )
})

it('merges thoughts back to back into the first, and leaves everything else in place', () => {
  type Item = { id: string; thought?: string }
  const items: Item[] = [
    { id: 'a', thought: 'One.' },
    { id: 'b', thought: 'Two. ' },
    { id: 'tool' },
    { id: 'c', thought: 'Three.' },
  ]
  const merged = mergeThoughts(
    items,
    (item) => item.thought ?? null,
    (first, thought) => ({ ...first, thought }),
  )
  expect(merged).toEqual([{ id: 'a', thought: 'One.\n\nTwo.' }, { id: 'tool' }, { id: 'c', thought: 'Three.' }])
  // A thought alone keeps its identity.
  expect(merged[2]).toBe(items[3])
})

it('cuts a row around its code so only the command or path is monospace', () => {
  expect(workRowParts('Ran pnpm test', 'pnpm test')).toEqual({ before: 'Ran ', code: 'pnpm test', after: '' })
  expect(workRowParts('Read a.ts +2 more', 'a.ts')).toEqual({ before: 'Read ', code: 'a.ts', after: ' +2 more' })
  expect(workRowParts('Run the tests', undefined)).toBeNull()
  expect(workRowParts('Run the tests', 'pnpm test')).toBeNull()
  expect(toolWorkRow({ name: 'Bash', kind: 'execute', title: 'Ran ls', code: 'ls' }).code).toBe('ls')
})
