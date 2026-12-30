import { expect, it } from 'vitest'
import {
  contextLabel,
  contextLine,
  contextRows,
  editContext,
  knownContext,
  toggleContext,
  withEdit,
  type ChatContextItem,
  type ContextEdit,
} from '../src/chat/chatContext'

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

it('lists what is in use first and finds a repository by its name or its folder', () => {
  const repositories = [
    { id: 'api', name: 'api', root: '/code/acme/api' },
    { id: 'web', name: 'web', root: '/code/garden/web' },
    { id: 'group', name: 'group', root: null },
  ]
  const opened = [{ kind: 'repository' as const, id: 'web' }]
  const names = (search: string) =>
    contextRows({
      repositories,
      opened,
      items: opened,
      edits: [{ item: { kind: 'folder', path: '/notes' }, on: true }],
      search,
    }).map((row) => row.name)
  expect(names('')).toEqual(['web', 'notes', 'api', 'group'])
  expect(names('ACME')).toEqual(['api'])
  expect(names('web garden')).toEqual(['web'])
  expect(names('nothing')).toEqual([])
})

it('says whether Context holds the repositories of a line, and gives the list with and without them', () => {
  const folder = { kind: 'folder' as const, path: '/notes' }
  const api = { kind: 'repository' as const, id: 'api' }
  expect(contextLine([folder, api], [{ id: 'api' }])).toEqual({ held: true, without: [folder], with: [folder, api] })
  expect(contextLine([folder, api], [{ id: 'api' }, { id: 'web' }]).held).toBe(false)
  expect(contextLine([], [{ id: 'api' }])).toEqual({ held: false, without: [], with: [api] })
})

it('keeps what the person ticked over the answer that comes after, and moves no row for it', () => {
  const repositories = ['api', 'web'].map((id) => ({ id, name: id, root: `/code/${id}` }))
  const [api, web]: ChatContextItem[] = [
    { kind: 'repository', id: 'api' },
    { kind: 'repository', id: 'web' },
  ]
  const added: ChatContextItem = { kind: 'folder', path: '/added' }
  const rows = (items: ChatContextItem[], edits: ContextEdit[]) =>
    contextRows({ repositories, opened: [web!], items, edits, search: '' }).map((row) => row.name)

  let edits = withEdit([], web!, false)
  edits = withEdit(edits, added, true)
  expect(rows([web!], edits)).toEqual(['web', 'added', 'api'])
  // The host holds more than was known: it is ticked too, the person's own choices stand, and a new folder is last.
  const answer = [web!, api!, notes]
  expect(editContext(answer, edits)).toEqual([api, notes, added])
  expect(rows(answer, edits)).toEqual(['web', 'added', 'api', 'Notes'])
  // Turned over again, a folder keeps its row.
  edits = withEdit(withEdit(edits, notes, false), added, false)
  expect(editContext(answer, edits)).toEqual([api])
  expect(rows(answer, edits)).toEqual(['web', 'added', 'api', 'Notes'])
})

it('knows a context from the thread itself, and says so when an older host does not tell', () => {
  expect(knownContext({ items: [{ kind: 'folder', path: '/notes', ctx: 'c1' }, ramu as never], removed: [] })).toEqual([
    { kind: 'folder', path: '/notes' },
    ramu,
  ])
  expect(knownContext(undefined)).toBeNull()
})
