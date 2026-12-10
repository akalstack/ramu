import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { turnDiffFiles } = appModule('runtime/turnDiff')

const diff = `diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,3 @@
 keep
-old
+new
 end
diff --git a/gone.txt b/gone.txt
deleted file mode 100644
--- a/gone.txt
+++ /dev/null
@@ -1,2 +0,0 @@
-one
-two
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
`

test('a turn’s diff splits into its files with numbered lines and counts, leaving headers and binaries out', () => {
  const files = turnDiffFiles(diff)
  assert.deepEqual(
    files.map((file) => [file.path, file.additions, file.deletions]),
    [
      ['src/a.ts', 1, 1],
      ['gone.txt', 0, 2],
    ],
  )
  assert.deepEqual(
    files[0].lines.map((line) => [line.type, line.text, line.old, line.new]),
    [
      ['hunk', '@@ -1,3 +1,3 @@', undefined, undefined],
      ['ctx', 'keep', 1, 1],
      ['del', 'old', 2, undefined],
      ['add', 'new', undefined, 2],
      ['ctx', 'end', 3, 3],
    ],
  )
})

test('an empty or header-only diff has no files', () => {
  assert.deepEqual(turnDiffFiles(''), [])
  assert.deepEqual(turnDiffFiles('diff --git a/x b/x\nindex 1..2\n'), [])
})
