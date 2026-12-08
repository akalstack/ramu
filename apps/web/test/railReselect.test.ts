import { describe, expect, it } from 'vitest'
import { reselectShowsThreadList } from '../src/navigation/railReselect'

describe('pressing Threads while Threads is on screen', () => {
  it('goes back to the list from an open thread', () => {
    expect(reselectShowsThreadList({ sidebar: 'projects', activeTaskId: 't1' }, false)).toBe(true)
  })

  it('goes back to the list from a workspace tool beside the thread', () => {
    expect(reselectShowsThreadList({ sidebar: 'scm', activeTaskId: 't1' }, false)).toBe(true)
  })

  it('goes to the list from the overview instead of reopening the thread left last', () => {
    expect(reselectShowsThreadList({ sidebar: 'work', activeTaskId: 't1' }, false)).toBe(true)
  })

  it('changes nothing on the list itself', () => {
    expect(reselectShowsThreadList({ sidebar: 'projects', activeTaskId: null }, false)).toBe(false)
  })

  it('keeps a new thread being written, so its draft stays', () => {
    expect(reselectShowsThreadList({ sidebar: 'projects', activeTaskId: null }, true)).toBe(false)
    expect(reselectShowsThreadList({ sidebar: 'projects', activeTaskId: 't1' }, true)).toBe(false)
  })
})
