import type { TaskUiState, ViewDescriptor } from '../types'

/** Tabs a thread or project shows by itself (`threads`, `start`): a saved layout names them only as its active tab. */
type DrawnView = Extract<ViewDescriptor, { kind: 'threads' | 'start' }>
/** A tab that comes back with its thread. */
export type SavedView = Exclude<ViewDescriptor, DrawnView>
export type SavedViewKind = SavedView['kind']

/** Each kind that is saved, with whether hosts on 1.1.0 and older accept it. They refuse a layout holding any other. */
const SAVED_KINDS: Record<SavedViewKind, 'every-host' | 'newer-hosts'> = {
  agent: 'every-host',
  file: 'every-host',
  diff: 'every-host',
  git: 'every-host',
  review: 'every-host',
  checkout: 'every-host',
  explorer: 'every-host',
  scm: 'every-host',
  sources: 'every-host',
  aside: 'every-host',
  agents: 'every-host',
  command: 'every-host',
  browser: 'every-host',
  terminal: 'every-host',
  conflict: 'newer-hosts',
  'pull-request': 'newer-hosts',
  artifact: 'newer-hosts',
  routine: 'newer-hosts',
  screen: 'newer-hosts',
  pulls: 'newer-hosts',
  outputs: 'newer-hosts',
  routines: 'newer-hosts',
  repositories: 'newer-hosts',
  started: 'newer-hosts',
}

/** Whether a tab of this kind, which a newer build may have saved, comes back with its thread. */
export const isSavedKind = (kind: string): kind is SavedViewKind => Object.hasOwn(SAVED_KINDS, kind)

/** The layout an older host accepts, without the tabs it does not know, or null when it knows them all. */
export function olderHostTaskUi(state: TaskUiState): TaskUiState | null {
  const views = state.views.filter((view) => isSavedKind(view.kind) && SAVED_KINDS[view.kind] === 'every-host')
  return views.length === state.views.length ? null : { ...state, views }
}
