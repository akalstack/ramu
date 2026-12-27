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
import { TOOLBAR_CONTROL_CLASS } from '@/components/button-classes'
import { ChipMenu } from '@/components/chip-menu'
import { Combobox } from '@/components/combobox'
import { ClearFilters, ListToolbar, ToolbarFilter, ToolbarSearch } from '@/components/page-header'
import { SearchField } from '@/components/search-field'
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
  return (
    <ListToolbar>
      <ToolbarSearch ref={searchRef}>
        <SearchField
          value={view.query}
          onChange={(query) => onChange({ ...view, query })}
          label={t('Search routines')}
          placeholder={t('Search name, prompt or message')}
          size="sm"
          shortcut={searchRef ? '/' : undefined}
        />
      </ToolbarSearch>
      {FILTERS.filter((key) => !without.includes(key)).map((key) => {
        const values = offered[key]
        if (!values) return null
        const { label, all, name } = labels(key)
        const options = [{ value: '', label: all }, ...values.map((value) => ({ value, label: name(value) }))]
        const choose = (value: string) => onChange({ ...view, [key]: value })
        return (
          <ToolbarFilter
            key={key}
            chosen={!!view[key]}
            clearLabel={t('Clear {0} filter', { '0': label })}
            onClear={() => choose('')}
          >
            {key === 'project' ? (
              <Combobox
                bare
                label={label}
                searchPlaceholder={t('Search repositories')}
                value={view[key]}
                options={options}
                className={TOOLBAR_CONTROL_CLASS}
                onChange={choose}
              />
            ) : (
              <ChipMenu label={label} value={view[key]} options={options} onChange={choose} />
            )}
          </ToolbarFilter>
        )
      })}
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
      <ClearFilters count={routineNarrowing(view)} onClear={() => onChange({ ...ROUTINE_VIEW, sort: view.sort })} />
    </ListToolbar>
  )
}
