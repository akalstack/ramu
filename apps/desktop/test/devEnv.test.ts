import { join } from 'node:path'
import { expect, it } from 'vitest'
import { devEnv } from '../scripts/dev-env.mjs'

const home = join('/home', 'ana')
const data = join(home, '.config')
const env = (parent: NodeJS.ProcessEnv) => devEnv(parent, 'linux', home)

it('gives a development run its own data and worktree folders, never the installed ones', () => {
  const own = { RAMU_USER_DATA: join(data, 'Ramu Dev'), RAMU_WORKTREES: join(home, '.ramu', 'dev', 'worktrees') }
  expect(env({})).toEqual(own)
  // What a terminal inside the installed Ramu passes on.
  expect(env({ RAMU_USER_DATA: join(data, 'Ramu'), RAMU_SOCKET: '/tmp/ramu.sock' })).toEqual(own)
})

it('keeps the folders chosen for a run', () => {
  const chosen = { RAMU_USER_DATA: '/tmp/profile', RAMU_WORKTREES: '/tmp/trees' }
  expect(env(chosen)).toEqual(chosen)
})
