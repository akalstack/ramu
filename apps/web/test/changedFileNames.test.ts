import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/editor/FileIcon', () => ({ FileIcon: () => null }))
const { sharedNames } = await import('../src/sidebar/FileRow')

describe('sharedNames', () => {
  it('names only the files that need their folder beside them', () => {
    const shared = sharedNames(['a/index.ts', 'b/index.ts', 'a/util.ts', 'readme.md'])
    expect([...shared]).toEqual(['index.ts'])
  })
  it('is empty when every name is unique', () => {
    expect(sharedNames(['a/x.ts', 'b/y.ts']).size).toBe(0)
  })
})
