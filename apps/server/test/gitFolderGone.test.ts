import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'

const started = vi.hoisted(() => ({ times: 0 }))
vi.mock('../src/agent/spawnWorker', async (original) => {
  const real = await original<typeof import('../src/agent/spawnWorker')>()
  return {
    ...real,
    spawnCommand: (...args: Parameters<typeof real.spawnCommand>) => (started.times++, real.spawnCommand(...args)),
  }
})
// The tests' setup has loaded it with the real one.
vi.resetModules()
const { git } = await import('../src/workspace/git')

const root = mkdtempSync(join(tmpdir(), 'ramu-git-gone-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('says a folder is gone, starts no more git in it, and reads it again once it is back', async () => {
  const folder = join(root, 'repo')
  for (let n = 0; n < 3; n += 1)
    await expect(git(folder, ['--version'])).rejects.toThrow('That file or folder no longer exists.')
  expect(started.times).toBe(1)
  mkdirSync(folder)
  await expect(git(folder, ['--version'])).resolves.toContain('git version')
})
