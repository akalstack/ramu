import { Search, X } from '@/icons'
import { cn } from 'cn'
import { Button } from './desktop-button'
import { Kbd } from './ui/kbd'
import { Input } from './desktop-input'
import { t } from '../i18n'
import { CLEARS_FILTERS } from '../lib/clearFilters'

/**
 * The toolbar field takes the toolbar controls' fill, so a search and the dropdowns beside it read as one row. The global
 * field rules in styles.css set every input's fill outside a layer, so these win with `!`.
 */
const SMALL_INPUT = 'bg-hover! hover:bg-fill-hover! focus:bg-fill-hover!'

/** The filter above a sidebar or file list: always filled, as quietly as a row under the pointer. */
export const LIST_FILTER_INPUT = 'bg-(--row-hover)! hover:bg-fill! focus:bg-fill-hover!'

/**
 * A filter field with its search mark, a clear button once it has text, and Escape to clear it. Both sizes take the
 * fields' corner; `size="sm"` is the 28px field that sits in a row of toolbar controls. `shortcut` shows the key that
 * focuses it while it is empty, at the same inset on the right as the search mark on the left.
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder = label,
  size = 'default',
  className,
  inputClassName,
  shortcut,
  maxLength,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  size?: 'default' | 'sm'
  className?: string
  inputClassName?: string
  /** The key that focuses the field, already formatted ("/", "⌘K"). */
  shortcut?: string
  maxLength?: number
}) {
  return (
    <div data-search-field={size} className={cn('relative min-w-0', className)}>
      <Search
        size={13}
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            // Clears the field first; a second Escape reaches whatever owns the view.
            event.stopPropagation()
            onChange('')
          }
        }}
        placeholder={placeholder}
        aria-label={label}
        size={size}
        maxLength={maxLength}
        // A long placeholder or query ends in an ellipsis instead of being cut mid-letter at the field's edge.
        className={cn(
          'truncate pl-8',
          (value || shortcut) && 'pr-9',
          !value && '@max-[128px]/search:pr-2.5',
          size === 'sm' && SMALL_INPUT,
          inputClassName,
        )}
      />
      {shortcut && !value && (
        <Kbd className="absolute top-1/2 right-2.5 -translate-y-1/2 @max-[128px]/search:hidden!" aria-hidden>
          {shortcut}
        </Kbd>
      )}
      {value && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn(
            'absolute top-1/2 -translate-y-1/2 text-muted-foreground',
            // Inside the small field the clear button keeps 4px clear of its edges.
            size === 'sm' ? 'right-1 size-5 min-h-5' : 'right-1',
          )}
          aria-label={t('Clear search')}
          {...CLEARS_FILTERS}
          onClick={() => onChange('')}
        >
          <X size={12} />
        </Button>
      )}
    </div>
  )
}
