import { describe, expect, it } from 'vitest'
import { memoryMarks, savedLine, stripMemoryMarks, turnMemory, usedLine } from '../src/chat/memoryUse'
import type { AgentEvent } from '../src/types'

const ID = '9e716e2e-603d-47f9-a2be-7212640cb247'
const OTHER = '217aa8b4-7a3f-4510-bc39-026a9dcd7e25'

const text = (value: string): AgentEvent => ({ kind: 'text', text: value }) as AgentEvent
const call = (toolUseId: string, name: string, input: Record<string, unknown>): AgentEvent =>
  ({ kind: 'tool-use', toolUseId, name: `mcp__ramu__${name}`, summary: '', input: JSON.stringify(input) }) as AgentEvent
const say = (words: string, values: Record<string, unknown> = {}) =>
  words.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))

/** Results by call id; a call missing here is still running. */
const results =
  (byId: Record<string, unknown>, failed: string[] = []) =>
  (id: string) =>
    id in byId
      ? {
          text: typeof byId[id] === 'string' ? (byId[id] as string) : JSON.stringify(byId[id]),
          failed: failed.includes(id),
        }
      : undefined

describe('memory markers', () => {
  it('reads each cited note once and removes the markers from the reply', () => {
    const reply = `Built on the external drive [memory:${ID}]. Tagged it as before [memory:${OTHER}] [memory:${ID}].`
    expect(memoryMarks(reply)).toEqual([ID, OTHER])
    expect(stripMemoryMarks(reply)).toBe('Built on the external drive. Tagged it as before.')
  })

  it('holds back a marker still arriving at the end of a streaming reply', () => {
    expect(stripMemoryMarks('Done [memory:9e71')).toBe('Done')
    expect(stripMemoryMarks('Done [mem')).toBe('Done')
    // A bracket that cannot start a marker, and anything mid-text, stay as written.
    expect(stripMemoryMarks('see [link](x) and [note]')).toBe('see [link](x) and [note]')
    expect(stripMemoryMarks('an array [1, 2]')).toBe('an array [1, 2]')
  })

  it('ignores markers too short to be an id', () => {
    expect(memoryMarks('[memory:abc]')).toEqual([])
  })
})

describe('turnMemory', () => {
  it('counts a cited note as used, with its title from a search in the same turn', () => {
    const events = [
      call('a', 'memory_search', { query: 'android build' }),
      text(`Building on the drive with 2 workers [memory:${ID}].`),
    ]
    const memory = turnMemory(events, results({ a: [{ id: ID, title: 'Android build: use the drive' }] }))
    expect(memory).toEqual({ used: [{ id: ID, title: 'Android build: use the drive' }], saved: [] })
  })

  it('counts a read note only once the agent goes on working after reading it', () => {
    const read = call('a', 'memory_read', { id: ID })
    const result = results({ a: { id: ID, title: 'Before tagging: cancel the run' } })
    expect(turnMemory([read], result).used).toEqual([])
    expect(turnMemory([read, call('b', 'Bash', { command: 'git tag' })], result).used).toEqual([
      { id: ID, title: 'Before tagging: cancel the run' },
    ])
  })

  it('does not count a search alone, a failed read or a read still running', () => {
    expect(turnMemory([call('a', 'memory_search', { query: 'x' }), text('ok')], results({ a: [] })).used).toEqual([])
    expect(
      turnMemory([call('a', 'memory_read', { id: ID }), text('ok')], results({ a: 'Not found' }, ['a'])).used,
    ).toEqual([])
    expect(turnMemory([call('a', 'memory_read', { id: ID }), text('ok')], results({})).used).toEqual([])
  })

  it('lists what the turn saved or rewrote, once per note, and leaves those off the used line', () => {
    const events = [
      call('a', 'memory_read', { id: OTHER }),
      call('b', 'memory_update', { id: OTHER, title: 'Run tests per package', reason: 'more exact' }),
      call('c', 'memory_save', { kind: 'feedback', title: 'Reply in Indonesian', content: 'x' }),
      call('d', 'memory_update', { id: ID, title: 'Reply in Indonesian, briefly', reason: 'shorter' }),
      text('Saved.'),
    ]
    const memory = turnMemory(
      events,
      results({
        a: { id: OTHER, title: 'Run tests' },
        b: { id: OTHER, title: 'Run tests per package' },
        c: { action: 'added', memory: { id: ID, title: 'Reply in Indonesian' }, related: [] },
        d: { id: ID, title: 'Reply in Indonesian, briefly' },
      }),
    )
    expect(memory.used).toEqual([])
    expect(memory.saved).toEqual([
      { id: OTHER, title: 'Run tests per package', change: 'updated' },
      // Rewritten later in the turn, it is still the note this turn added: Undo archives it.
      { id: ID, title: 'Reply in Indonesian, briefly', change: 'added' },
    ])
  })

  it('shows nothing for a save that found the note already there, or a note the turn forgot', () => {
    const events = [
      call('a', 'memory_save', { kind: 'user', title: 'Prefers pnpm', content: 'x' }),
      call('b', 'memory_read', { id: OTHER }),
      call('c', 'memory_forget', { id: OTHER, reason: 'wrong' }),
      text(`Done [memory:${OTHER}]`),
    ]
    const memory = turnMemory(
      events,
      results({
        a: { action: 'exists', memory: { id: ID, title: 'Prefers pnpm' } },
        b: { id: OTHER, title: 'Old' },
        c: { archived: OTHER },
      }),
    )
    expect(memory).toEqual({ used: [], saved: [] })
  })

  it('still finds the note in a result kept shortened', () => {
    const cut = `{"action":"added","memory":{"id":"${ID}","kind":"project","scope":"project","title":"Deploy on Fridays","content":"Lorem ipsu`
    expect(
      turnMemory(
        [call('a', 'memory_save', { kind: 'project', title: 'Deploy on Fridays', content: 'x' })],
        results({ a: cut }),
      ).saved,
    ).toEqual([{ id: ID, title: 'Deploy on Fridays', change: 'added' }])
  })

  it('reads calls that come through the deferred catalog', () => {
    const viaCatalog = {
      kind: 'tool-use',
      toolUseId: 'a',
      name: 'mcp__ramu__tool_invoke',
      summary: '',
      input: JSON.stringify({ name: 'memory_read', arguments: { id: ID } }),
    } as AgentEvent
    expect(turnMemory([viaCatalog, text('next')], results({ a: { id: ID, title: 'T' } })).used).toEqual([
      { id: ID, title: 'T' },
    ])
  })
})

describe('memory lines', () => {
  it('names one note and counts several', () => {
    expect(usedLine([{ id: ID, title: 'Use the drive' }], say)).toBe('Used your note: Use the drive')
    expect(usedLine([{ id: ID }], say)).toBe('Used 1 of your notes')
    expect(usedLine([{ id: ID }, { id: OTHER }], say)).toBe('Used 2 of your notes')
    expect(savedLine([{ id: ID, title: 'Prefers pnpm', change: 'added' }], say)).toBe('Saved to memory: Prefers pnpm')
    expect(
      savedLine(
        [
          { id: ID, title: 'a', change: 'added' },
          { id: OTHER, title: 'b', change: 'updated' },
        ],
        say,
      ),
    ).toBe('Saved 2 notes to memory')
  })
})
