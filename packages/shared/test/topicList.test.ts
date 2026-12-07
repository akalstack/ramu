import { describe, expect, it } from 'vitest'
import { topicMovedTo } from '../src/topicList'

describe('topicMovedTo', () => {
  const layout = { top: ['a', 'b'], folders: [{ id: 'f', topicIds: ['c'] }], channels: ['g'] }

  it('takes a topic from its place to the end of the folder', () => {
    expect(topicMovedTo(layout, 'a', 'f')).toEqual({
      folderIds: ['f'],
      topics: [
        { id: 'b', folderId: null },
        { id: 'c', folderId: 'f' },
        { id: 'a', folderId: 'f' },
        { id: 'g', folderId: null },
      ],
    })
  })

  it('takes a topic out of its folder to the end of the top level', () => {
    expect(topicMovedTo(layout, 'c', null).topics.slice(0, 3)).toEqual([
      { id: 'a', folderId: null },
      { id: 'b', folderId: null },
      { id: 'c', folderId: null },
    ])
  })
})
