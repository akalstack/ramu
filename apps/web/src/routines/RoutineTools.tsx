import { type Ref } from 'react'
import { NO_PROJECT, type Routine, type RoutineRun } from '@ramu/shared/types'
import {
  NO_REPOSITORY,
  ROUTINE_FILTERS,
  ROUTINE_SORTS,
  ROUTINE_VIEW,
  routineFilterValues,
  routineNarrowing,
  type ListedRoutine,
  type RoutineFilterKey,
  type RoutineView,
} from '@ramu/shared/routineList'
import type { ListChoice } from '@ramu/shared/chat/workViews'
import { ChipMenu } from '@/components/chip-menu'
import { ListTools } from '@/components/list-tools'
import { ToolbarFilter } from '@/components/page-header'
import { t } from '../i18n'

const FILTERS: RoutineFilterKey[] = ['state', 'kind', 'trigger', 'project', 'host']

/** A host's routines with what the list's filters read of each. */
export const listedRoutines = (
  host: string,
  routines: readonly Routine[],
  runs: readonly RoutineRun[],
  projectName: (id: string) => string | undefined,
): ListedRoutine[] =>
  routines.map((routine) => ({
    host,
    routine,
    lastRun: runs.find((run) => run.routineId === routine.id),
    project: routine.projectId === NO_PROJECT ? null : (projectName(routine.projectId) ?? null),
  }))

/** Search, filters and order above a list of routines, on the Routines page and beside a project alike. */
export function RoutineToolbar({
  entries,
  view,
  onChange,
  hostName = (id) => id,
  searchRef,
  without = [],
}: {
  /** Every routine of the list, narrowed or not. */
  entries: readonly ListedRoutine[]
  view: RoutineView
  onChange: (view: RoutineView) => void
  hostName?: (id: string) => string
  searchRef?: Ref<HTMLDivElement>
  /** Filters that make no sense where the list is. */
  without?: readonly RoutineFilterKey[]
}) {
  const offered = routineFilterValues(entries, view)
  const labels = (key: RoutineFilterKey) =>
    key === 'project'
      ? {
          label: t('Repository'),
          all: t('All repositories'),
          name: (value: string) => (value === NO_REPOSITORY ? t('No repository') : value),
        }
      : key === 'host'
        ? { label: t('Hosts'), all: t('All hosts'), name: hostName }
        : {
            label: t(ROUTINE_FILTERS[key].label),
            all: t(ROUTINE_FILTERS[key].all),
            name: (value: string) => t(ROUTINE_FILTERS[key].values[value]!),
          }
  const filters = FILTERS.filter((key) => !without.includes(key)).flatMap((key): ListChoice[] => {
    const values = offered[key]
    if (!values) return []
    const { label, all, name } = labels(key)
    return [
      {
        key,
        label,
        value: view[key],
        options: [{ value: '', label: all }, ...values.map((value) => ({ value, label: name(value) }))],
        ...(key === 'project' ? { search: t('Search repositories') } : null),
      },
    ]
  })
  return (
    <ListTools
      label={t('Search routines')}
      placeholder={t('Search name, prompt or message')}
      query={view.query}
      filters={filters}
      onChange={(key, value) => onChange({ ...view, [key]: value })}
      narrowed={routineNarrowing(view)}
      onClear={() => onChange({ ...ROUTINE_VIEW, sort: view.sort })}
      searchRef={searchRef}
    >
      <ToolbarFilter
        chosen={view.sort !== ROUTINE_VIEW.sort}
        clearLabel={t('Sort by {0}', { '0': t(ROUTINE_SORTS[ROUTINE_VIEW.sort]) })}
        onClear={() => onChange({ ...view, sort: ROUTINE_VIEW.sort })}
      >
        <ChipMenu
          label={t('Sort')}
          value={view.sort}
          options={Object.entries(ROUTINE_SORTS).map(([value, label]) => ({ value, label: t(label) }))}
          onChange={(sort) => onChange({ ...view, sort: sort as RoutineView['sort'] })}
        />
      </ToolbarFilter>
    </ListTools>
  )
}
