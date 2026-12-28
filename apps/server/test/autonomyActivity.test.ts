import { expect, it } from 'vitest'
import { AutonomyActivity } from '../src/agent/autonomyActivity'

function store() {
  const state = new Map<string, unknown>()
  return {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  }
}

it('lists what the Undo tier did, newest first, and undoes it once', async () => {
  const deleted: string[] = []
  const activity = new AutonomyActivity(store() as never)
  activity.undoable('routine_create', ({ id }) => void deleted.push(String(id)))
  activity.record({ tool: 'repository_create', taskId: 't', projectId: 'p', summary: '' })
  const made = activity.record({
    tool: 'routine_create',
    taskId: 't',
    projectId: 'p',
    summary: 'Standup',
    data: { id: 'r1' },
  })
  expect(activity.list().map((entry) => [entry.tool, entry.group, entry.undoable])).toEqual([
    ['routine_create', 'routines', true],
    ['repository_create', 'projects', false],
  ])
  const undone = await activity.undo(made.id)
  expect(undone.undoneAt).toBeTypeOf('number')
  await activity.undo(made.id)
  expect(deleted).toEqual(['r1'])
  await expect(activity.undo(activity.list()[1]!.id)).rejects.toThrow(/cannot undo/)
})
