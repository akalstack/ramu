import { Search, X } from '@/icons'
import { cn } from 'cn'
import { Button } from './desktop-button'
import { Input } from './desktop-input'
import { t } from '../i18n'

/** A filter field with its search mark, a clear button once it has text, and Escape to clear it. */
export function SearchField({
  value,
  onChange,
  label,
  placeholder = label,
  className,
  inputClassName,
  compact = false,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  className?: string
  inputClassName?: string
  /** The 24px filter search of a list's filter row (DIRECTION.md): caption text on the pane, a hairline drawn inside. */
  compact?: boolean
}) {
  return (
    <div data-search-field className={cn('relative min-w-0', className)}>
      <Search
        size={13}
        className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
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
        className={cn(
          'pl-7',
          value && 'pr-7',
          compact &&
            'h-6! min-h-6! border-transparent bg-transparent! text-[length:var(--font-caption)]! shadow-[inset_0_0_0_1px_var(--line)]',
          inputClassName,
        )}
      />
      {value && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute right-1 top-1/2 size-6 -translate-y-1/2 text-muted-foreground"
          aria-label={t('Clear search')}
          title={t('Clear search')}
          onClick={() => onChange('')}
        >
          <X size={12} />
        </Button>
      )}
    </div>
  )
}
