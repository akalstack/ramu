import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { cn } from 'cn'
import { ListFilter } from '@/icons'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatCount, t } from '../i18n'
import { toolsRoom } from '../workspace/paneSizes'
import { useRoom } from '../workspace/useRoom'
import { TOOLBAR_CONTROL_CLASS } from './button-classes'
import { ChipMenu } from './chip-menu'
import { Combobox, type ComboboxOption } from './combobox'
import { ClearFilters, TOOLBAR_ROW_CLASS, ToolbarButton, ToolbarFilter, ToolbarSearch } from './page-header'

export interface LineFilter {
  key: string
  label: string
  value: string
  /** The value that leaves the list whole. */
  none?: string
  options: readonly ComboboxOption[]
  /** The search inside a long list of options. */
  search?: string
  clearLabel?: string
  /** It orders the list rather than narrowing it, so it is not counted as a filter. */
  order?: boolean
  onChange: (value: string) => void
}

const isChosen = ({ value, none = '' }: LineFilter) => value !== none
const shownValue = ({ value, label, options }: LineFilter) =>
  options.find((option) => option.value === value)?.label ?? label

function FilterControl({ filter }: { filter: LineFilter }) {
  const { label, value, none = '', options, search, clearLabel, onChange } = filter
  return (
    <ToolbarFilter
      chosen={isChosen(filter)}
      clearLabel={clearLabel ?? t('Clear {0} filter', { '0': label })}
      onClear={() => onChange(none)}
    >
      {search ? (
        <Combobox
          bare
          label={label}
          searchPlaceholder={search}
          value={value}
          options={options}
          className={TOOLBAR_CONTROL_CLASS}
          onChange={onChange}
        />
      ) : (
        <ChipMenu label={label} value={value} options={[...options]} onChange={onChange} />
      )}
    </ToolbarFilter>
  )
}

/**
 * A search and its filters on one line. Where the search and every filter's value don't fit whole, the filters go
 * behind one button that says how many of them narrow the list, and the search keeps the line.
 */
export function FilterLine({
  search,
  searchRef,
  filters,
  narrowed,
  onClear,
  children,
}: {
  search?: ReactNode
  searchRef?: Ref<HTMLDivElement>
  filters: readonly LineFilter[]
  /** How many of the search and filters narrow the list. */
  narrowed: number
  onClear: () => void
  /** Stays on the line after the filters. */
  children?: ReactNode
}) {
  // What the filters and the actions after them take when nothing is cut, measured from a copy that is never seen: it
  // stays while they are behind their button, so a new value, language or font size is judged there too.
  const whole = useRef<HTMLDivElement>(null)
  const after = useRef<HTMLDivElement>(null)
  const [taken, setTaken] = useState(0)
  const measure = useCallback(() => setTaken((whole.current?.offsetWidth ?? 0) + (after.current?.offsetWidth ?? 0)), [])
  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    for (const part of [whole.current, after.current]) if (part) observer.observe(part)
    return () => observer.disconnect()
  }, [measure])
  const [fits, row] = useRoom(toolsRoom(taken))
  const active = filters.filter((filter) => !filter.order && isChosen(filter)).length
  return (
    <div ref={row} className={cn(TOOLBAR_ROW_CLASS, 'relative flex-1')}>
      <div ref={whole} aria-hidden="true" className="pointer-events-none invisible absolute flex w-max gap-1.5">
        {filters.map((filter) => (
          <span key={filter.key} className={cn(TOOLBAR_CONTROL_CLASS, 'max-w-60')}>
            <span className="min-w-0 truncate before:content-[attr(data-value)]" data-value={shownValue(filter)} />
            <span className="size-3 flex-none" />
          </span>
        ))}
        {narrowed > 1 && <span className="w-7" />}
      </div>
      {search ? <ToolbarSearch ref={searchRef}>{search}</ToolbarSearch> : <span />}
      {fits || !filters.length ? (
        <>
          {filters.map((filter) => (
            <FilterControl key={filter.key} filter={filter} />
          ))}
          <ClearFilters count={narrowed} onClear={onClear} />
        </>
      ) : (
        <Popover>
          <ToolbarFilter chosen={active > 0} clearLabel={t('Clear filters')} onClear={onClear}>
            <PopoverTrigger
              render={
                <ToolbarButton
                  aria-label={active ? t('Filters: {0} active', { '0': active }) : t('Filters')}
                  title={t('Filters')}
                >
                  <ListFilter size={14} aria-hidden="true" />
                  {active > 0 && <span className="tabular-nums">{formatCount(active)}</span>}
                </ToolbarButton>
              }
            />
          </ToolbarFilter>
          <PopoverContent align="end" sideOffset={6} className="w-60 gap-2.5 p-3" aria-label={t('Filters')}>
            {filters.map((filter) => (
              <div key={filter.key} className="flex min-w-0 flex-col gap-1">
                <span className="text-caption text-muted-foreground">{filter.label}</span>
                <FilterControl filter={filter} />
              </div>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {children && (
        <div ref={after} className="flex flex-none items-center gap-1.5">
          {children}
        </div>
      )}
    </div>
  )
}
