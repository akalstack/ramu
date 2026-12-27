import { useState } from 'react'
import { View } from 'react-native'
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
import { X } from '../icons'
import { space } from '../theme'
import { ListSearch } from './ListSearch'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Chip, Sheet } from './ui'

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
  const [picking, setPicking] = useState<(typeof FILTERS)[number] | 'sort' | null>(null)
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
  const options: { value: string; name: string }[] =
    picking === 'sort'
      ? Object.entries(ROUTINE_SORTS).map(([value, sort]) => ({ value, name: say(sort) }))
      : picking
        ? ['', ...(offered[picking] ?? [])].map((value) => ({ value, name: name(picking, value) }))
        : []
  return (
    <>
      <ListSearch
        value={view.query}
        onChangeText={(query) => onChange({ ...view, query })}
        label={say('Search routines')}
      />
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: space.s,
          paddingHorizontal: space.l,
          paddingTop: space.m,
        }}
      >
        {FILTERS.filter((key) => offered[key]).map((key) => (
          <Chip
            key={key}
            label={name(key, view[key])}
            accessibilityLabel={`${label(key)}: ${name(key, view[key])}`}
            selected={!!view[key]}
            chevron
            onPress={() => setPicking(key)}
          />
        ))}
        <Chip
          label={say(ROUTINE_SORTS[view.sort])}
          accessibilityLabel={`${say('Sort')}: ${say(ROUTINE_SORTS[view.sort])}`}
          selected={view.sort !== ROUTINE_VIEW.sort}
          chevron
          onPress={() => setPicking('sort')}
        />
        {routineNarrowing(view) ? (
          <Chip icon={X} label={say('Clear filters')} onPress={() => onChange({ ...ROUTINE_VIEW, sort: view.sort })} />
        ) : null}
      </View>
      <Sheet
        open={picking !== null}
        onClose={() => setPicking(null)}
        title={picking === 'sort' ? say('Sort') : picking ? label(picking) : ''}
      >
        <SheetGroup>
          {options.map((option) => (
            <SheetOption
              key={option.value || 'all'}
              title={option.name}
              selected={picking !== null && view[picking] === option.value}
              onPress={() => {
                if (picking) onChange({ ...view, [picking]: option.value })
                setPicking(null)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
    </>
  )
}
