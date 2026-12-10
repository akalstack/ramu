import { afterEach, expect, it, vi } from 'vitest'
import { listedThreadIds } from '../src/sidebar/projects/ThreadList'

afterEach(() => vi.unstubAllGlobals())

/** A stand-in for a sidebar element: a long list names its threads; a row outside one names itself. */
const element = (data: { taskRows?: string; taskId?: string }, inList = false) => ({
  dataset: data,
  parentElement: { closest: () => (inList ? {} : null) },
})

it('orders range selection over every listed thread, including rows a long list has not drawn', () => {
  const found = [
    element({ taskId: 'pinned' }),
    element({ taskRows: JSON.stringify(['a', 'b', 'c']) }),
    // A drawn row of that list is already counted by the list.
    element({ taskId: 'b' }, true),
    element({ taskId: 'loose' }),
    element({ taskRows: JSON.stringify(['loose', 'd']) }),
  ]
  vi.stubGlobal('document', { querySelectorAll: () => found })
  expect(listedThreadIds()).toEqual(['pinned', 'a', 'b', 'c', 'loose', 'd'])
})
