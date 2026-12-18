import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { claudeAccountSettled } from '../src/providers/adapters/claude-code'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('reads again until the profile is saved after the credentials', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-claude-'))
  dirs.push(dir)
  const file = join(dir, '.claude.json')
  writeFileSync(file, '{}')
  const sleeps: number[] = []
  const account = await claudeAccountSettled({ CLAUDE_CONFIG_DIR: dir }, [1, 2, 3], async (ms) => {
    sleeps.push(ms)
    if (sleeps.length === 2)
      writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: 'me@example.com', accountUuid: 'u1' } }))
  })
  expect(account).toMatchObject({ email: 'me@example.com', accountKey: 'u1' })
  expect(sleeps).toEqual([1, 2])
})

it('does not wait when the config file is missing', async () => {
  const sleeps: number[] = []
  const account = await claudeAccountSettled(
    { CLAUDE_CONFIG_DIR: join(tmpdir(), 'ramu-no-such') },
    [1],
    async (ms) => void sleeps.push(ms),
  )
  expect(account).toEqual({})
  expect(sleeps).toEqual([])
})
