import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

let tmp: string

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-project-groups-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

const open = () => new Workspace(openDb(join(tmp, 'ramu.db')), join(tmp, 'worktrees'))
const work = { id: 'g', name: 'Work', place: 0, at: 1 }

it('keeps each project’s group across a restart, through a pin, and until it is taken out', async () => {
  const workspace = open()
  const make = (title: string) => workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
  const first = await make('first')
  const second = await make('second')
  const groups = (from: Workspace) => Object.fromEntries(from.listTasks().map((task) => [task.title, task.group]))
  expect(groups(workspace)).toEqual({ first: null, second: null })
  workspace.groupTasks([
    [first.id, work],
    [second.id, work],
    ['gone', work],
  ])
  workspace.setPinned(first.id, true)
  expect(groups(open())).toEqual({ first: work, second: work })
  workspace.groupTasks([[second.id, null]])
  expect(groups(workspace)).toEqual({ first: work, second: null })
})

it('leaves the database as an older Ramu opens it, and forgets a deleted project', async () => {
  const db = openDb(join(tmp, 'ramu.db'))
  const shape = () => [db.prepare('PRAGMA table_info(tasks)').all().length, db.prepare('PRAGMA user_version').get()]
  const before = shape()
  const workspace = new Workspace(db, join(tmp, 'worktrees'))
  const task = await workspace.createTask({ projectId: NO_PROJECT, title: 'one', mode: 'current' })
  workspace.groupTasks([[task.id, work]])
  expect(shape()).toEqual(before)
  await workspace.deleteTask(task.id, false)
  expect(db.prepare("SELECT key FROM app_state WHERE key LIKE 'project-group:%'").all()).toEqual([])
})
