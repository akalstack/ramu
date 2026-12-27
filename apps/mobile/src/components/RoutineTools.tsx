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
import { useSay } from '../i18n'
import { ListTools } from './ListTools'

/** The host has a chip of its own above every tab's list. */
const FILTERS: Exclude<RoutineFilterKey, 'host'>[] = ['state', 'kind', 'trigger', 'project']

/** Search, filters and order above a list of routines, as the desktop's toolbar has them. */
export function RoutineTools({
  entries,
  view,
  onChange,
}: {
  /** Every routine of the list, narrowed or not. */
  entries: readonly ListedRoutine[]
  view: RoutineView
  onChange: (view: RoutineView) => void
}) {
  const say = useSay()
  const offered = routineFilterValues(entries, view)
  const label = (key: (typeof FILTERS)[number]) => say(key === 'project' ? 'Repository' : ROUTINE_FILTERS[key].label)
  const name = (key: (typeof FILTERS)[number], value: string) =>
    key === 'project'
      ? !value
        ? say('All repositories')
        : value === NO_REPOSITORY
          ? say('No repository')
          : value
      : say(value ? ROUTINE_FILTERS[key].values[value]! : ROUTINE_FILTERS[key].all)
  return (
    <ListTools
      label={say('Search routines')}
      query={view.query}
      filters={FILTERS.filter((key) => offered[key]).map((key) => ({
        key,
        label: label(key),
        value: view[key],
        options: ['', ...offered[key]!].map((value) => ({ value, label: name(key, value) })),
      }))}
      sort={{
        key: 'sort',
        label: say('Sort'),
        value: view.sort,
        usual: ROUTINE_VIEW.sort,
        options: Object.entries(ROUTINE_SORTS).map(([value, sort]) => ({ value, label: say(sort) })),
      }}
      onChange={(key, value) => onChange({ ...view, [key]: value })}
      narrowed={routineNarrowing(view)}
      onClear={() => onChange({ ...ROUTINE_VIEW, sort: view.sort })}
    />
  )
}
