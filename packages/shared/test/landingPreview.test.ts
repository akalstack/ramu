import { describe, expect, it } from 'vitest'
import { foldedInPreview, previewFiles, previewSummary } from '../src/landingPreview'
import { patchRows } from '../src/pullRequests'

const diff = [
  'diff --git a/src/card.tsx b/src/card.tsx',
  'index 1111111..2222222 100644',
  '--- a/src/card.tsx',
  '+++ b/src/card.tsx',
  '@@ -1,2 +1,2 @@',
  ' keep',
  '-old',
  '+new',
  'diff --git a/src/new.ts b/src/new.ts',
  'new file mode 100644',
  'index 0000000..3333333',
  '--- /dev/null',
  '+++ b/src/new.ts',
  '@@ -0,0 +1 @@',
  '+export {}',
  'diff --git a/gone.md b/gone.md',
  'deleted file mode 100644',
  '--- a/gone.md',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
  'diff --git a/old/name.ts b/new/name.ts',
  'similarity index 100%',
  'rename from old/name.ts',
  'rename to new/name.ts',
  '',
].join('\n')

describe('previewFiles', () => {
  it('gives each file of what would land its own patch, as the Changes review reads a pull request’s files', () => {
    const files = previewFiles({
      files: [
        { path: 'src/card.tsx', added: 1, removed: 1 },
        { path: 'src/new.ts', added: 1, removed: 0 },
        { path: 'gone.md', added: 0, removed: 1 },
        { path: 'new/name.ts', added: 0, removed: 0 },
        { path: 'logo.png', added: 0, removed: 0, binary: true },
      ],
      diff,
      truncated: false,
    })
    expect(files.map((file) => [file.path, file.status, file.additions, file.deletions])).toEqual([
      ['src/card.tsx', 'modified', 1, 1],
      ['src/new.ts', 'added', 1, 0],
      ['gone.md', 'removed', 0, 1],
      ['new/name.ts', 'renamed', 0, 0],
      ['logo.png', 'modified', 0, 0],
    ])
    expect(files[0]!.patch).toBe('@@ -1,2 +1,2 @@\n keep\n-old\n+new')
    expect(files[3]).toMatchObject({ previousPath: 'old/name.ts', patch: null })
    expect(files[4]!.patch).toBeNull()
    // The rows the review's diff view numbers come out of the patch as they would from GitHub's.
    expect(patchRows(files[0]!.patch!).length).toBeGreaterThan(0)
  })

  it('marks files past the diff’s cut as truncated, keeping every file in the list', () => {
    const files = previewFiles({
      files: [
        { path: 'src/card.tsx', added: 1, removed: 1 },
        { path: 'later.ts', added: 900, removed: 0 },
      ],
      diff: diff.split('diff --git a/src/new.ts')[0]!,
      truncated: true,
    })
    expect(files).toHaveLength(2)
    expect(files[1]).toMatchObject({ path: 'later.ts', patch: null, truncated: true })
  })

  it('keeps the summary header’s totals from the file list', () => {
    expect(
      previewSummary({
        files: [
          { path: 'a', added: 200, removed: 30 },
          { path: 'b', added: 20, removed: 3 },
        ],
        threads: [{ taskId: 't', title: 'T', conflict: ['a'] }],
      }),
    ).toEqual({ files: 2, added: 220, removed: 33, conflicts: 1 })
  })
})

describe('foldedInPreview', () => {
  it('folds rebuilt generated files and lockfiles at first, leaving source files open', () => {
    const generated = ['packages/shared/src/rpcResults.generated.ts']
    expect(foldedInPreview('packages/shared/src/rpcResults.generated.ts', generated)).toBe(true)
    expect(foldedInPreview('pnpm-lock.yaml', generated)).toBe(true)
    expect(foldedInPreview('apps/ios/Podfile.lock', generated)).toBe(true)
    expect(foldedInPreview('src/generated/client.ts', [])).toBe(true)
    expect(foldedInPreview('src/card.tsx', generated)).toBe(false)
  })
})
