import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEFAULT_APP_PREFERENCES } from '@ramu/shared/types'
import { parseBranchTypes, DEFAULT_BRANCH_TYPES } from '@ramu/shared/workspaceDefaults'
import { SettingsStore } from '../src/settings/settingsStore'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-branch-default-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const open = (newInstall = false) => {
  const store = new SettingsStore(dir, undefined, newInstall)
  const { worktreeBranchNaming: naming, worktreeBranchPrefix: prefix, worktreeBranchTypes } = store.preferences()
  store.close()
  return { naming, prefix, types: parseBranchTypes(worktreeBranchTypes) }
}
const save = (settings: object) => writeFileSync(join(dir, 'settings.json'), JSON.stringify(settings))

it('names branches by type of work on a new install, and still after a restart', () => {
  const expected = { naming: 'semantic', prefix: 'ramu/', types: DEFAULT_BRANCH_TYPES }
  expect(open(true)).toEqual(expected)
  expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))).toMatchObject({
    worktreeBranchNaming: 'semantic',
  })
  expect(open()).toEqual(expected)
})

it('keeps the fixed prefix on an existing install that never chose, whatever its settings file holds', () => {
  const { worktreeBranchTypes: _new, ...before } = DEFAULT_APP_PREFERENCES
  save(before)
  expect(open()).toMatchObject({ naming: 'fixed', prefix: 'ramu/' })
  save({ accent: 'teal' })
  expect(open()).toMatchObject({ naming: 'fixed', prefix: 'ramu/' })
  // Its database is there, its settings file is not.
  rmSync(join(dir, 'settings.json'))
  expect(open()).toMatchObject({ naming: 'fixed', prefix: 'ramu/' })
})

it('keeps the prefixes naming by type used before they were a setting, for someone who had chosen it', () => {
  save({ worktreeBranchNaming: 'semantic' })
  expect(open().types).toEqual(['feat/', 'fix/', 'docs/', 'refactor/', 'chore/'])
  save({ worktreeBranchNaming: 'semantic', worktreeBranchTypes: 'bugfix/' })
  expect(open().types).toEqual(['bugfix/'])
})
