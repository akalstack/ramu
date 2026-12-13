import { describe, expect, it } from 'vitest'
import { normalizeScope, scopeOverlap, SCOPE_MAX } from '../src/threadScope'

describe('scopeOverlap', () => {
  it('names the running thread’s changed files a glob in the new scope covers', () => {
    expect(
      scopeOverlap(['apps/web/src/sidebar/**'], {
        scope: [],
        files: ['apps/web/src/sidebar/projects/TaskRow.tsx', 'apps/server/src/index.ts'],
      }),
    ).toEqual({ files: ['apps/web/src/sidebar/projects/TaskRow.tsx'], more: 0 })
  })

  it('meets another scope through a file one names and the other covers', () => {
    expect(scopeOverlap(['apps/web/src'], { scope: ['apps/web/src/App.tsx'], files: [] }).files).toEqual([
      'apps/web/src/App.tsx',
    ])
    expect(scopeOverlap(['apps/web/src/App.tsx'], { scope: ['apps/web/**'], files: [] }).files).toEqual([
      'apps/web/src/App.tsx',
    ])
    expect(scopeOverlap(['src/{a,b}.ts'], { scope: [], files: ['src/b.ts'] }).files).toEqual(['src/b.ts'])
    expect(scopeOverlap(['src/**/a.ts'], { scope: [], files: ['src/a.ts'] }).files).toEqual(['src/a.ts'])
  })

  it('finds no overlap between different folders, or for a file the glob does not reach', () => {
    expect(scopeOverlap(['apps/web/**'], { scope: ['apps/server/**'], files: ['apps/mobile/src/a.ts'] }).files).toEqual(
      [],
    )
    expect(scopeOverlap(['src/*.ts'], { scope: [], files: ['src/deep/a.ts'] }).files).toEqual([])
  })

  it('does not warn for two broad globs or folders alone, only for files changed or named under them', () => {
    expect(scopeOverlap(['packages/shared/**'], { scope: ['packages/shared/**', 'apps/web/src'], files: [] })).toEqual({
      files: [],
      more: 0,
    })
    expect(
      scopeOverlap(['packages/shared/src/**/*.ts'], { scope: ['packages/shared/src/chat/*.ts'], files: [] }).files,
    ).toEqual([])
    expect(
      scopeOverlap(['packages/shared/**'], {
        scope: ['packages/shared/**'],
        files: ['packages/shared/src/threadScope.ts'],
      }).files,
    ).toEqual(['packages/shared/src/threadScope.ts'])
  })

  it('never warns without a declared scope, so similar titles or briefs alone start both threads', () => {
    // Two threads about the sidebar: one names files, the other only says what it is about.
    expect(
      scopeOverlap([], { scope: ['apps/web/src/sidebar/**'], files: ['apps/web/src/sidebar/projects/TaskRow.tsx'] }),
    ).toEqual({ files: [], more: 0 })
  })

  it('names at most ten files and counts the rest', () => {
    const files = Array.from({ length: 13 }, (_, index) => `src/f${index}.ts`)
    expect(scopeOverlap(['src/**'], { scope: [], files })).toMatchObject({ more: 3 })
  })
})

describe('normalizeScope', () => {
  it('drops blanks, repeats, a leading ./ and trailing slashes, keeping at most the limit', () => {
    expect(normalizeScope([' ./src/ ', 'src', '', 'docs/a.md'])).toEqual(['src', 'docs/a.md'])
    expect(normalizeScope(Array.from({ length: 60 }, (_, index) => `f${index}`))).toHaveLength(SCOPE_MAX)
  })
})
