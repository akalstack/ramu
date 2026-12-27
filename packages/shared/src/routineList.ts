import { LIST_SEARCH_MIN, matchesWords, searchWords } from './listView'
import { routineKind } from './routineKind'
import { isReminder } from './routineTriggers'
import type { Routine, RoutineRun } from './types'

/** Search, filters and order for a list of routines, the same on the Routines page, in a project and on the phone. */
export interface RoutineView {
  query: string
  state: '' | RoutineState
  kind: '' | 'message' | 'agent' | 'reminder'
  trigger: '' | RoutineTrigger
  /** A project's name, which hosts can share, or `NO_REPOSITORY`. */
  project: string
  host: string
  sort: RoutineSort
}

type RoutineState = 'active' | 'paused' | 'failed' | 'finished'
type RoutineTrigger = 'schedule' | 'webhook' | 'forge' | 'connector' | 'checks'
type RoutineSort = 'next' | 'last' | 'name'
/** The filters, each a choice of one value; empty shows all. */
export type RoutineFilterKey = 'state' | 'kind' | 'trigger' | 'project' | 'host'

export const ROUTINE_VIEW: RoutineView = {
  query: '',
  state: '',
  kind: '',
  trigger: '',
  project: '',
  host: '',
  sort: 'next',
}
/** The value of the repository filter for routines that run in none. */
export const NO_REPOSITORY = '\n'

export interface ListedRoutine {
  host: string
  routine: Routine
  lastRun: RoutineRun | undefined
  /** Null for a routine in no project. */
  project: string | null
}

/** A filter's name, what it reads while it shows all, and its values' names, in English for the apps to translate. */
export const ROUTINE_FILTERS: Record<
  Exclude<RoutineFilterKey, 'project' | 'host'>,
  { label: string; all: string; values: Record<string, string> }
> = {
  state: {
    label: 'State',
    all: 'All states',
    values: { active: 'Active', paused: 'Paused', failed: 'Last run failed', finished: 'Finished' },
  },
  kind: {
    label: 'Kind',
    all: 'All kinds',
    values: { message: 'Messages', agent: 'Agent runs', reminder: 'Reminders' },
  },
  trigger: {
    label: 'Started by',
    all: 'Any start',
    values: {
      schedule: 'Schedule',
      webhook: 'Webhook',
      forge: 'GitHub event',
      connector: 'Connector event',
      checks: 'Failed checks',
    },
  },
}
export const ROUTINE_SORTS: Record<RoutineSort, string> = { next: 'Next run', last: 'Last run', name: 'Name' }

const failedRun = (run: RoutineRun | undefined) => run?.status === 'failed' || run?.status === 'interrupted'

/** Every value of a filter a routine counts under: a paused one whose last run failed is found by either. */
const VALUES: Record<RoutineFilterKey, (entry: ListedRoutine) => string[]> = {
  state: ({ routine, lastRun }) => [
    routine.state === 'completed' ? 'finished' : routine.state,
    ...(failedRun(lastRun) ? ['failed'] : []),
  ],
  kind: ({ routine }) => [routineKind(routine), ...(isReminder(routine) ? ['reminder'] : [])],
  trigger: ({ routine: { rule } }) => [
    rule.kind === 'webhook' || rule.kind === 'forge' || rule.kind === 'connector' || rule.kind === 'checks'
      ? rule.kind
      : 'schedule',
  ],
  project: ({ project }) => [project ?? NO_REPOSITORY],
  host: ({ host }) => [host],
}

/** What is searched: a routine's name, and what it does or sends. */
const wordsOf = ({ routine }: ListedRoutine) =>
  [
    routine.name,
    routine.prompt,
    routine.message,
    ...(routine.steps ?? []).flatMap((step) => Object.values(step).filter((value) => typeof value === 'string')),
  ].join('\n')

const RANK = { active: 0, paused: 1, completed: 2 } as const
const ORDER: Record<RoutineSort, (a: ListedRoutine, b: ListedRoutine) => number> = {
  next: (a, b) =>
    RANK[a.routine.state] - RANK[b.routine.state] ||
    (a.routine.nextRunAt ?? Infinity) - (b.routine.nextRunAt ?? Infinity) ||
    0,
  last: (a, b) => (b.lastRun?.dueAt ?? 0) - (a.lastRun?.dueAt ?? 0),
  name: () => 0,
}

/** The routines a view shows, in its order. */
export function viewRoutines(entries: readonly ListedRoutine[], view: RoutineView): ListedRoutine[] {
  const words = searchWords(view.query)
  const keys = (Object.keys(VALUES) as RoutineFilterKey[]).filter((key) => view[key])
  return entries
    .filter(
      (entry) => keys.every((key) => VALUES[key](entry).includes(view[key])) && matchesWords(wordsOf(entry), words),
    )
    .sort((a, b) => ORDER[view.sort](a, b) || a.routine.name.localeCompare(b.routine.name))
}

/**
 * The values each filter offers: those some routine has. A filter with one value would change nothing, so it is left
 * out unless it is on. Messages and reminders are one choice while every message is a reminder.
 */
export function routineFilterValues(
  entries: readonly ListedRoutine[],
  view: RoutineView,
): Partial<Record<RoutineFilterKey, string[]>> {
  const offered: Partial<Record<RoutineFilterKey, string[]>> = {}
  for (const key of Object.keys(VALUES) as RoutineFilterKey[]) {
    const found = new Set(entries.flatMap(VALUES[key]))
    if (key === 'kind') {
      const same = entries.every((entry) => {
        const kinds = VALUES.kind(entry)
        return kinds.includes('message') === kinds.includes('reminder')
      })
      if (same && view.kind !== 'message') found.delete('message')
    }
    if (view[key]) found.add(view[key])
    if (found.size < 2 && !view[key]) continue
    offered[key] =
      key === 'project' || key === 'host'
        ? [...found].sort((a, b) => +(a === NO_REPOSITORY) - +(b === NO_REPOSITORY) || a.localeCompare(b))
        : Object.keys(ROUTINE_FILTERS[key].values).filter((value) => found.has(value))
  }
  return offered
}

/** How many of a view's search and filters narrow the list. */
export const routineNarrowing = (view: RoutineView) =>
  Number(!!view.query.trim()) + (Object.keys(VALUES) as RoutineFilterKey[]).filter((key) => view[key]).length

/** Whether the list is long enough to search, or is being narrowed. */
export const showsRoutineTools = (total: number, view: RoutineView) =>
  total >= LIST_SEARCH_MIN || routineNarrowing(view) > 0
