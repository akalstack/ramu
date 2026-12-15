import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { NO_PROJECT } from '@ramu/shared/types'

let tmp: string

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-thread-order-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

const open = () => new Workspace(openDb(join(tmp, 'ramu.db')), join(tmp, 'worktrees'))
const positions = (workspace: Workspace) =>
  Object.fromEntries(workspace.listTasks().map((task) => [task.title, task.position]))

it('keeps the places a drag gave threads, across a restart, and a pin starts on top again', async () => {
  const workspace = open()
  const make = (title: string) => workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
  const first = await make('first')
  const second = await make('second')
  await make('new')
  workspace.reorderTasks([
    [second.id, 0],
    [first.id, 1],
    ['gone', 2],
  ])
  expect(positions(open())).toEqual({ first: 1, second: 0, new: null })
  // Pinned or unpinned, it moves to another part of the list, where it arrives as a new row does.
  workspace.setPinned(first.id, true)
  expect(positions(workspace)).toEqual({ first: null, second: 0, new: null })
})
