import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { filesToCheck } from './quick-check.mjs'

test('reads every file that differs from the base, and all of them after a config change', () => {
  const root = mkdtempSync(join(tmpdir(), 'ramu-quick-'))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd: root,
    })
  const write = (name, text = name) => writeFileSync(join(root, name), text)
  try {
    git('init', '-q')
    for (const name of ['same.ts', 'edited.ts', 'gone.ts']) write(name)
    git('add', '.')
    git('commit', '-qm', 'base')
    git('branch', 'base')
    write('committed.ts')
    git('add', '.')
    git('commit', '-qm', 'work')
    write('edited.ts', 'changed')
    write('new file.ts')
    rmSync(join(root, 'gone.ts'))
    assert.deepEqual(filesToCheck(root, 'base').sort(), ['committed.ts', 'edited.ts', 'new file.ts'])

    write('eslint.config.mjs')
    assert.deepEqual(filesToCheck(root, 'base'), ['.'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
