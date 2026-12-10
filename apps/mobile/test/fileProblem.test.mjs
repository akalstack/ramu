import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileProblemView } from '@ramu/shared/systemErrors'
import { plainErrorText } from '../src/runtime/plainError.ts'

const deleted = "ENOENT: no such file or directory, stat '/Users/me/repo/public/wordmark.svg'"
const viewer = readFileSync(new URL('../src/components/FileViewer.tsx', import.meta.url), 'utf8')

test('a deleted file reads as deleted, with its change, a restore and Close, and no path', () => {
  const problem = fileProblemView(new Error(deleted), {
    hostName: 'Studio',
    change: { staged: null, unstaged: 'deleted' },
  })
  assert.equal(problem.title, 'This file was deleted')
  assert.deepEqual(problem.actions, ['viewChange', 'restore', 'close'])
  assert.equal(problem.detail, null)
})

test('the phone viewer draws the problem instead of the raw error and reads the file again when it returns', () => {
  assert.match(viewer, /fileProblemView\(failure/)
  assert.doesNotMatch(viewer, /<T tone="bad">\{state\.message\}<\/T>/)
  // View the change opens the file's Changes; Restore uses Source Control's discard; a returning file reads again.
  assert.match(viewer, /onPress=\{\(\) => setMode\('changes'\)\}/)
  assert.match(viewer, /'git\.discard', taskId, repoId, \[path\]/)
  assert.match(viewer, /payload\.path === path\)\s*setAttempt/)
})

test('a toast words a raw system error plainly, naming only the file, and keeps a host’s sentence', () => {
  const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')
  assert.equal(plainErrorText(deleted, say), '“wordmark.svg” no longer exists. It may have been moved or deleted.')
  assert.equal(plainErrorText('The thread was archived.', say), 'The thread was archived.')
  assert.equal(plainErrorText('EMFILE: too many open files', say), 'EMFILE: too many open files')
})
