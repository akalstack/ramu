import type { ReactNode, Ref } from 'react'
import type { ListChoice } from '@ramu/shared/chat/workViews'
import { t } from '../i18n'
import { TOOLBAR_CONTROL_CLASS } from './button-classes'
import { ChipMenu } from './chip-menu'
import { Combobox } from './combobox'
import { ClearFilters, ListToolbar, ToolbarFilter, ToolbarSearch } from './page-header'
import { SearchField } from './search-field'

/** The search and filters above a list, as every page's toolbar has them. `children` come after the filters, such as its sort. */
export function ListTools({
  label,
  placeholder,
  query,
  filters,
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
  filters: readonly ListChoice[]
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
      <ToolbarSearch ref={searchRef}>
        <SearchField
          value={query}
          onChange={(value) => onChange('query', value)}
          label={label}
          placeholder={placeholder}
          size="sm"
          shortcut={searchRef ? '/' : undefined}
        />
      </ToolbarSearch>
      {filters.map(({ key, label, value, options, search }) => (
        <ToolbarFilter
          key={key}
          chosen={!!value}
          clearLabel={t('Clear {0} filter', { '0': label })}
          onClear={() => onChange(key, '')}
        >
          {search ? (
            <Combobox
              bare
              label={label}
              searchPlaceholder={search}
              value={value}
              options={options}
              className={TOOLBAR_CONTROL_CLASS}
              onChange={(next) => onChange(key, next)}
            />
          ) : (
            <ChipMenu label={label} value={value} options={options} onChange={(next) => onChange(key, next)} />
          )}
        </ToolbarFilter>
      ))}
      {children}
      <ClearFilters count={narrowed} onClear={onClear} />
    </ListToolbar>
  )
}
