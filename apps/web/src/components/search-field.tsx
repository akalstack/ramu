import { Search, X } from '@/icons'
import { cn } from 'cn'
import { Button } from './desktop-button'
import { Input } from './desktop-input'
import { t } from '../i18n'

/**
 * The compact field (DIRECTION.md `.fsearch`): chip height, caption text and a hairline instead of a fill. The global
 * field rules in styles.css set every input's height and fill outside a layer, so these win with `!`.
 */
const SMALL_INPUT =
  'h-6! min-h-6! rounded-(--radius-chip)! border-transparent bg-transparent! py-0! text-[length:var(--font-caption)]! shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover!'

/**
 * A filter field with its search mark, a clear button once it has text, and Escape to clear it. `size="sm"` is the
 * chip-height field that sits in a row of filter chips.
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder = label,
  size = 'default',
  className,
  inputClassName,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  size?: 'default' | 'sm'
  className?: string
  inputClassName?: string
}) {
  return (
    <div data-search-field className={cn('relative min-w-0', className)}>
      <Search
        size={size === 'sm' ? 12 : 13}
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
        className={cn('pl-7', value && 'pr-7', size === 'sm' && SMALL_INPUT, inputClassName)}
      />
      {value && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn(
            'absolute top-1/2 -translate-y-1/2 text-muted-foreground',
            size === 'sm' ? 'right-0.5 size-5' : 'right-1 size-6',
          )}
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
