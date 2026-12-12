import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findChecks, saveChecks, type CheckSetupHost } from '../src/background/checkSetup'
import { git } from '../src/workspace/git'
import { PROJECT_CONFIG_SCHEMA_URL } from '@ramu/shared/projectConfig'

let dir: string, root: string

const commit = async (cwd: string, files: Record<string, string>) => {
  for (const [file, text] of Object.entries(files)) writeFileSync(join(cwd, file), text)
  await git(cwd, ['add', '.'])
  await git(cwd, ['commit', '-q', '-m', 'change'])
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-check-setup-test-'))
  root = join(dir, 'shop')
  await git(dir, ['init', '-q', '-b', 'main', root])
  for (const [key, value] of [
    ['user.email', 'ana@example.com'],
    ['user.name', 'Ana'],
    ['commit.gpgsign', 'false'],
  ])
    await git(root, ['config', key!, value!])
  await commit(root, {
    'package.json': JSON.stringify({ scripts: { lint: 'eslint .', test: 'vitest run', build: 'vite build' } }),
    'package-lock.json': '{}',
    'ramu.json': '{\n  "name": "shop"\n}\n',
  })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('findChecks', () => {
  it('tries each check once in a clean checkout of the default branch and proposes only the ones that pass', async () => {
    // Uncommitted work in the project's checkout never reaches the clean one.
    writeFileSync(join(root, 'package.json'), '{"scripts": {"test": "exit 1"}}')
    const seen: string[] = []
    const host: CheckSetupHost = {
      run: vi.fn(async (cwd: string, command: string) => {
        seen.push(command)
        expect(cwd).not.toBe(root)
        expect(JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).scripts.lint).toBe('eslint .')
        return command === 'npm run lint' ? { ok: false, output: 'lint: 3 problems' } : { ok: true, output: '' }
      }),
    }
    const { proposal, change } = await findChecks(
      { root, repoId: 'repo', repo: 'shop', signal: new AbortController().signal },
      host,
    )
    expect(seen).toEqual(['npm ci', 'npm run lint', 'npm run test', 'npm run build'])
    expect(change).toEqual({
      checks: ['npm ci', 'npm run test', 'npm run build'],
      test: 'npm run test',
      build: 'npm run build',
    })
    expect(proposal).toMatchObject({ file: 'ramu.json', checks: change.checks })
    expect(proposal.tried.find((check) => !check.ok)).toEqual({
      command: 'npm run lint',
      ok: false,
      output: 'lint: 3 problems',
    })
    expect(proposal.diff).toContain('+  "deliver": {')
    expect(proposal.diff).toContain('+  "name": "shop",')
    // The clean checkout is gone again.
    const checkout = vi.mocked(host.run).mock.calls[0]![0]
    expect(existsSync(checkout)).toBe(false)
    expect(await git(root, ['worktree', 'list'])).not.toContain(checkout)
  })

  it('asks the agent only when detection leaves the commands open, and still tries what it says', async () => {
    await commit(root, { 'package.json': '{}', 'package-lock.json': '', 'pyproject.toml': '[project]\nname = "x"\n' })
    await git(root, ['rm', '-q', 'package.json', 'package-lock.json'])
    await git(root, ['commit', '-q', '-m', 'python'])
    const resolve = vi.fn(async (prompt: string) => {
      expect(prompt).toContain('pyproject.toml')
      return 'Use: ["pip install -e .", "python -m pytest"]'
    })
    const run = vi.fn(async (_cwd: string, command: string) => ({
      ok: command !== 'pip install -e .',
      output: 'no pip',
    }))
    const { proposal, change } = await findChecks(
      { root, repoId: 'repo', repo: 'shop', signal: new AbortController().signal },
      { run, resolve },
    )
    expect(resolve).toHaveBeenCalledOnce()
    expect(run.mock.calls.map((call) => call[1])).toEqual(['pip install -e .'])
    expect(proposal.tried).toEqual([
      { command: 'pip install -e .', ok: false, output: 'no pip' },
      { command: 'python -m pytest', ok: false, output: 'Not run: installing failed.' },
    ])
    expect(change.checks).toEqual([])
    expect(proposal.diff).toBe('')
  })
})

describe('saveChecks', () => {
  it('commits only the configuration file, keeping the thread’s other changes uncommitted', async () => {
    writeFileSync(join(root, 'notes.md'), 'draft')
    await git(root, ['add', 'notes.md'])
    await saveChecks(root, 'ramu.json', { checks: ['npm ci', 'npm test'], test: 'npm test' })
    expect(JSON.parse(await git(root, ['show', 'HEAD:ramu.json']))).toEqual({
      $schema: PROJECT_CONFIG_SCHEMA_URL,
      name: 'shop',
      stack: { test: 'npm test' },
      deliver: { checks: ['npm ci', 'npm test'] },
    })
    expect((await git(root, ['diff', '--cached', '--name-only'])).trim()).toBe('notes.md')
    expect((await git(root, ['log', '-1', '--format=%s'])).trim()).toBe('Set up checks for Deliver')
  })

  it('creates the file when the project has none', async () => {
    await git(root, ['rm', '-q', 'ramu.json'])
    await git(root, ['commit', '-q', '-m', 'no config'])
    await saveChecks(root, 'ramu.json', { checks: ['go test ./...'] })
    expect(JSON.parse(await git(root, ['show', 'HEAD:ramu.json']))).toEqual({
      $schema: PROJECT_CONFIG_SCHEMA_URL,
      deliver: { checks: ['go test ./...'] },
    })
  })
})
