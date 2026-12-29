import type { ReactNode, Ref } from 'react'
import type { ListChoice } from '@ramu/shared/chat/workViews'
import { FilterLine, type LineFilter } from './filter-line'
import { ListToolbar } from './page-header'
import { SearchField } from './search-field'

/** The search and filters above a list, as every page's toolbar has them. `children` come after the filters. */
export function ListTools({
  label,
  placeholder,
  query,
  filters,
  sort,
  onChange,
  narrowed,
  onClear,
  searchRef,
  children,
}: {
  /** Names the search. */
  label: string
  placeholder?: string
  query: string
  filters: readonly (ListChoice & Pick<LineFilter, 'none' | 'clearLabel'>)[]
  /** The list's order, after its filters. */
  sort?: LineFilter
  /** The search reports under `query`, a filter under its own key. */
  onChange: (key: string, value: string) => void
  /** How many of the search and filters narrow the list. */
  narrowed: number
  onClear: () => void
  /** Given on a page whose `/` key moves to the search. */
  searchRef?: Ref<HTMLDivElement>
  children?: ReactNode
}) {
  return (
    <ListToolbar>
      <FilterLine
        search={
          <SearchField
            value={query}
            onChange={(value) => onChange('query', value)}
            label={label}
            placeholder={placeholder}
            size="sm"
            shortcut={searchRef ? '/' : undefined}
          />
        }
        searchRef={searchRef}
        filters={[
          ...filters.map((filter) => ({ ...filter, onChange: (value: string) => onChange(filter.key, value) })),
          ...(sort ? [{ ...sort, order: true }] : []),
        ]}
        narrowed={narrowed}
        onClear={onClear}
      >
        {children}
      </FilterLine>
    </ListToolbar>
  )
}
