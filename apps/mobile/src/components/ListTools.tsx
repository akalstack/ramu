import { useState } from 'react'
import { View } from 'react-native'
import type { ListChoice } from '@ramu/shared/chat/workViews'
import { useSay } from '../i18n'
import { X } from '../icons'
import { space } from '../theme'
import { ListSearch } from './ListSearch'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Chip, Sheet } from './ui'

/** The search and filters above a list, as the desktop's toolbar has them: each filter is a chip that opens its values. */
export function ListTools({
  label,
  query,
  filters,
  sort,
  onChange,
  narrowed,
  onClear,
}: {
  /** Names the search. */
  label: string
  query: string
  filters: readonly ListChoice[]
  /** The list's order, marked as changed when it is not `usual`. */
  sort?: ListChoice & { usual: string }
  /** The search reports under `query`, a filter or the sort under its own key. */
  onChange: (key: string, value: string) => void
  /** How many of the search and filters narrow the list. */
  narrowed: number
  onClear: () => void
}) {
  const say = useSay()
  const [picking, setPicking] = useState<string | null>(null)
  const choices = sort ? [...filters, sort] : filters
  const picked = choices.find(({ key }) => key === picking)
  const nameOf = ({ value, options }: ListChoice) => options.find((option) => option.value === value)?.label ?? value
  return (
    <>
      <ListSearch value={query} onChangeText={(text) => onChange('query', text)} label={label} />
      {choices.length || narrowed ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingTop: space.m,
          }}
        >
          {choices.map((choice) => (
            <Chip
              key={choice.key}
              label={nameOf(choice)}
              accessibilityLabel={`${choice.label}: ${nameOf(choice)}`}
              selected={choice === sort ? sort.value !== sort.usual : !!choice.value}
              chevron
              onPress={() => setPicking(choice.key)}
            />
          ))}
          {narrowed ? <Chip icon={X} label={say('Clear filters')} onPress={onClear} /> : null}
        </View>
      ) : null}
      <Sheet open={!!picked} onClose={() => setPicking(null)} title={picked?.label ?? ''}>
        <SheetGroup>
          {(picked?.options ?? []).map((option) => (
            <SheetOption
              key={option.value || 'all'}
              title={option.label}
              selected={picked?.value === option.value}
              onPress={() => {
                if (picked) onChange(picked.key, option.value)
                setPicking(null)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
    </>
  )
}
