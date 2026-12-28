import { expect, it } from 'vitest'
import { joinTurnMemory, learnedInTurn, memoryRow } from '../src/chat/memoryRow'
import type { TurnMemory } from '../src/chat/memoryUse'
import { translate } from '../src/i18n'
import type { LearningJob, Memory } from '../src/types'

const review = (id: string, notes: string[], skills: [string, number | null][], more: Partial<LearningJob> = {}) =>
  ({
    id,
    sessionId: 's',
    projectId: null,
    seq: 1,
    status: 'applied',
    createdAt: 1,
    error: null,
    proposal: null,
    changes: {
      memories: notes.map((title) => ({ id: title, title, action: 'added', updatedAt: 1 })),
      skills: skills.map(([name, before]) => ({ id: name, name, before, after: 2 })),
    },
    ...more,
  }) as LearningJob
const note = (id: string, title: string, status = 'active') => ({ id, title, status }) as Memory
const saved = (...ids: string[]): TurnMemory['saved'] => ids.map((id) => ({ id, title: `Note ${id}`, change: 'added' }))
const draw = (
  memory: Partial<TurnMemory>,
  learned: LearningJob[] = [],
  { notes, done = [], language = 'en' }: { notes?: Memory[]; done?: string[]; language?: 'en' | 'id' } = {},
) =>
  memoryRow({ memory: { used: [], saved: [], ...memory }, learned, notes, done: new Set(done) }, (text, values) =>
    translate(language, text, values),
  )

it('says what changed in the title and what was only used beside it', () => {
  const row = draw({ saved: saved('a', 'b'), used: [{ id: 'u', title: 'Used' }] }, [
    review('j', [], [['Rerun a check', null]]),
  ])!
  expect(row.title).toBe('Saved 2 notes · Learned 1 new skill')
  expect(row.note).toBe('Used 1 note')
  expect(row.items.map((item) => [item.kind, item.title])).toEqual([
    ['saved', 'Note a'],
    ['saved', 'Note b'],
    ['learned', 'Rerun a check'],
    ['used', 'Used'],
  ])
})

it('says the same in Indonesian', () => {
  const row = draw({ saved: saved('a', 'b'), used: [{ id: 'u' }, { id: 'v' }] }, [review('j', [], [['Rerun', null]])], {
    language: 'id',
  })!
  expect(row.title).toBe('Menyimpan 2 catatan · Dipelajari: 1 skill baru')
  expect(row.note).toBe('Memakai 2 catatan')
})

it('says what was used when nothing changed, and has no row for nothing', () => {
  expect(draw({ used: [{ id: 'u', title: 'Phone first' }] })).toMatchObject({ title: 'Used your note: Phone first' })
  expect(draw({ used: [{ id: 'u' }, { id: 'v' }] })).toMatchObject({ title: 'Used 2 of your notes' })
  expect(draw({ used: [{ id: 'u' }] })!.note).toBeUndefined()
  expect(draw({})).toBeNull()
})

it('names a lone item, and counts one beside others', () => {
  expect(draw({ saved: saved('a') })!.title).toBe('Saved to memory: Note a')
  expect(draw({}, [review('j', [], [['Release', null]])])!.title).toBe('Learned: Release')
  expect(draw({}, [review('j', [], [['Release', 1]], { inUse: true, skillVersions: { release: 1 } })])!.title).toBe(
    'Skill fixed while in use: Release',
  )
  expect(
    draw({ saved: saved('a') }, [review('j', [], [['Release', 1]], { inUse: true, skillVersions: { release: 1 } })])!
      .title,
  ).toBe('Saved 1 note · Learned 1 updated skill')
})

it('keeps one line for a review of several items, which Undo takes back together', () => {
  const row = draw({}, [review('j', ['Use pnpm'], [['Release', null]]), review('k', ['Ask first'], [])])!
  expect(row.title).toBe('Learned 2 notes, 1 new skill')
  expect(row.items.map((item) => item.title)).toEqual(['Use pnpm, Release', 'Ask first'])
})

it('says Undone once nothing of it is left, and marks each line before that', () => {
  const undone = review('j', [], [['Release', null]], { status: 'undone' })
  const some = draw({ saved: saved('a') }, [undone])!
  expect(some.title).toBe('Saved 1 note · Learned 1 new skill')
  expect(some.items.map((item) => item.done)).toEqual([false, true])
  expect(draw({ saved: saved('a') }, [undone], { done: ['a'] })!.title).toBe(
    'Saved 1 note · Learned 1 new skill · Undone',
  )
  // Archived in Memory, from any device.
  expect(draw({ saved: saved('a') }, [], { notes: [note('a', 'Note a', 'archived')] })!.items[0]!.done).toBe(true)
})

it('fills titles in once the notes are read, and only then says one is gone', () => {
  const used = [{ id: 'u' }]
  expect(draw({ used })).toMatchObject({ title: 'Used 1 of your notes', items: [{ title: '…' }] })
  expect(draw({ used }, [], { notes: [note('u', 'Phone first')] })).toMatchObject({
    title: 'Used your note: Phone first',
    items: [{ title: 'Phone first' }],
  })
  expect(draw({ used }, [], { notes: [] })!.items[0]!.title).toBe('A note no longer in memory')
})

it('keeps what waits for the person out of the row', () => {
  const ask = review('ask', [], [], {
    status: 'pending',
    changes: undefined,
    proposal: JSON.stringify({ memories: [], skills: [{ name: 'Release' }], archive: [] }),
  })
  const applied = review('j', ['Use pnpm'], [])
  const running = review('r', [], [], { status: 'running', changes: undefined })
  expect(learnedInTurn([ask, applied, running])).toEqual({ learned: [applied], waiting: [ask] })
  expect(draw({}, [ask])).toBeNull()
})

it('joins the memory of work that ended more than once, each note once', () => {
  const joined = joinTurnMemory([
    { used: [{ id: 'u' }, { id: 'a' }], saved: saved('b') },
    {
      used: [{ id: 'u', title: 'Phone first' }],
      saved: [{ id: 'b', title: 'Renamed', change: 'updated' }, ...saved('a')],
    },
  ])
  expect(joined.used).toEqual([{ id: 'u', title: 'Phone first' }])
  // Still a new note, whose Undo archives it.
  expect(joined.saved.map(({ id, title, change }) => [id, title, change])).toEqual([
    ['b', 'Renamed', 'added'],
    ['a', 'Note a', 'added'],
  ])
})
