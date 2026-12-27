import { describe, expect, it } from 'vitest'
import {
  NO_REPOSITORY,
  ROUTINE_VIEW,
  routineFilterValues,
  routineNarrowing,
  showsRoutineTools,
  viewRoutines,
  type ListedRoutine,
} from '../src/routineList'
import type { Routine, RoutineRun } from '../src/types'

const entry = (
  name: string,
  routine: Partial<Routine> = {},
  rest: { run?: Partial<RoutineRun>; project?: string | null; host?: string } = {},
): ListedRoutine => ({
  host: rest.host ?? 'mac',
  project: rest.project === undefined ? 'api' : rest.project,
  lastRun: rest.run && ({ status: 'completed', dueAt: 0, ...rest.run } as RoutineRun),
  routine: {
    id: name,
    name,
    prompt: 'Work',
    targetTaskId: null,
    state: 'active',
    nextRunAt: null,
    rule: { kind: 'daily', time: '09:00' },
    ...routine,
  } as Routine,
})
const list = [
  entry('Triage', { nextRunAt: 30, rule: { kind: 'webhook' } as Routine['rule'] }, { run: { dueAt: 5 } }),
  entry('Standup', { nextRunAt: 10, prompt: '', message: 'Say what you did' }, { project: null }),
  entry('Backup', { state: 'paused', prompt: 'Copy the database' }, { run: { status: 'failed', dueAt: 9 } }),
  entry('Report', { state: 'completed' }, { run: { dueAt: 7 } }),
]
const names = (view: Partial<typeof ROUTINE_VIEW>) =>
  viewRoutines(list, { ...ROUTINE_VIEW, ...view }).map(({ routine }) => routine.name)

describe('the list of routines', () => {
  it('starts with the next to run, then the paused and the finished, and sorts by last run or name', () => {
    expect(names({})).toEqual(['Standup', 'Triage', 'Backup', 'Report'])
    expect(names({ sort: 'last' })).toEqual(['Backup', 'Report', 'Triage', 'Standup'])
    expect(names({ sort: 'name' })).toEqual(['Backup', 'Report', 'Standup', 'Triage'])
  })

  it('finds a routine by its name and by what it does or sends', () => {
    expect(names({ query: 'triage' })).toEqual(['Triage'])
    expect(names({ query: 'database copy' })).toEqual(['Backup'])
    expect(names({ query: 'what you did' })).toEqual(['Standup'])
  })

  it('filters by state, kind, start and repository, and by several at once', () => {
    expect(names({ state: 'failed' })).toEqual(['Backup'])
    expect(names({ state: 'paused' })).toEqual(['Backup'])
    expect(names({ state: 'finished' })).toEqual(['Report'])
    expect(names({ kind: 'reminder' })).toEqual(['Standup'])
    expect(names({ kind: 'agent', trigger: 'webhook' })).toEqual(['Triage'])
    expect(names({ project: NO_REPOSITORY })).toEqual(['Standup'])
  })

  it('offers only what the routines differ in, and keeps a filter that is on', () => {
    expect(routineFilterValues(list, ROUTINE_VIEW)).toEqual({
      state: ['active', 'paused', 'failed', 'finished'],
      // Every message here is a reminder, so the two are one choice.
      kind: ['agent', 'reminder'],
      trigger: ['schedule', 'webhook'],
      project: ['api', NO_REPOSITORY],
    })
    expect(routineFilterValues(list.slice(0, 1), ROUTINE_VIEW)).toEqual({})
    expect(routineFilterValues(list.slice(0, 1), { ...ROUTINE_VIEW, state: 'paused' })).toEqual({
      state: ['active', 'paused'],
    })
  })

  it('shows its tools once the list is long, and always while it is narrowed', () => {
    expect(showsRoutineTools(5, ROUTINE_VIEW)).toBe(false)
    expect(showsRoutineTools(6, ROUTINE_VIEW)).toBe(true)
    expect(showsRoutineTools(1, { ...ROUTINE_VIEW, kind: 'agent' })).toBe(true)
    expect(routineNarrowing({ ...ROUTINE_VIEW, query: 'a', kind: 'agent', sort: 'name' })).toBe(2)
  })
})
