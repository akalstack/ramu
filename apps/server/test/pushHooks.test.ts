import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parsePushHookMessage } from '@ramu/shared/pushHook'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as git from '../src/workspace/git'

// A bare remote, the person's checkout and a thread's worktree of it, whose pre-push hook runs a tool that only the
// installed dependencies provide. The tool is a local package, so installing it needs no network.
let tmp: string, remote: string, mine: string, tree: string
const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
const file = (path: string, text: string) => writeFileSync(join(mine, path), text)
const pushed = () => sh(remote, 'branch', '--list', 'work')

function setUp(hook = 'npm run lint', script = 'ramu-test-lint') {
  mkdirSync(join(mine, 'linter'))
  file('linter/package.json', JSON.stringify({ name: 'linter', version: '1.0.0', bin: { 'ramu-test-lint': 'x.js' } }))
  file('linter/x.js', '#!/usr/bin/env node\n')
  chmodSync(join(mine, 'linter/x.js'), 0o755)
  file(
    'package.json',
    JSON.stringify({
      name: 'app',
      version: '1.0.0',
      scripts: { lint: script },
      devDependencies: { linter: 'file:linter' },
    }),
  )
  execFileSync('npm', ['install', '--package-lock-only', '--offline'], { cwd: mine, stdio: 'pipe' })
  mkdirSync(join(mine, '.hooks'))
  file('.hooks/pre-push', `#!/bin/sh\n${hook}\n`)
  chmodSync(join(mine, '.hooks/pre-push'), 0o755)
  file('.gitignore', 'node_modules/\n')
  sh(mine, 'add', '-A')
  sh(mine, 'commit', '-q', '-m', 'Base')
  sh(mine, 'config', 'core.hooksPath', '.hooks')
  sh(mine, 'worktree', 'add', '-q', '-b', 'work', tree)
}

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-hook-'))
  remote = join(tmp, 'remote.git')
  mine = join(tmp, 'mine')
  tree = join(tmp, 'tree')
  sh(tmp, 'init', '-q', '--bare', '-b', 'main', remote)
  sh(tmp, 'clone', '-q', remote, mine)
  sh(mine, 'config', 'user.email', 'test@example.com')
  sh(mine, 'config', 'user.name', 'Test')
  sh(mine, 'config', 'commit.gpgsign', 'false')
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

const refusal = async (cwd: string, branch: string) => {
  const error = await git.push(cwd, branch).then(
    () => null,
    (e: Error) => e,
  )
  return parsePushHookMessage(error!.message)!
}

describe.skipIf(process.platform === 'win32')('pushing with a pre-push hook that needs dependencies', () => {
  it('installs them in a worktree that has none, then pushes through the hook', { timeout: 60_000 }, async () => {
    setUp()
    await git.push(tree, 'work')
    expect(existsSync(join(tree, 'node_modules/.bin/ramu-test-lint'))).toBe(true)
    expect(pushed()).toContain('work')
  })
  it('leaves the person’s own checkout alone and says what to run', async () => {
    setUp()
    const said = await refusal(mine, 'main')
    expect(said.values).toMatchObject({ tool: 'ramu-test-lint', command: 'npm ci' })
    expect(said.text).toContain('not installed')
    expect(existsSync(join(mine, 'node_modules'))).toBe(false)
  })
  it('names a tool that installing does not provide, and pushes nothing', { timeout: 60_000 }, async () => {
    setUp('ramu-test-lint-nowhere')
    const said = await refusal(tree, 'work')
    expect(said.values.tool).toBe('ramu-test-lint-nowhere')
    expect(pushed()).toBe('')
  })
  it('keeps any other hook failure as git reported it', async () => {
    setUp('echo lint found 3 problems >&2; exit 1')
    await expect(git.push(tree, 'work')).rejects.toThrow(/^git push failed: lint found 3 problems/)
    expect(existsSync(join(tree, 'node_modules'))).toBe(false)
  })
})
