import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { Button } from '@/components/desktop-button'
import { ChevronDown, ChevronUp, X } from '@/icons'
import type { Ref, RefObject } from 'react'
import { SearchInput } from '../SearchInput'

/** The find field over what it searches: how many matches there are, stepping through them, and closing it. */
export function FindBar({
  ref,
  label,
  field,
  query,
  count,
  current,
  searching = false,
  onQuery,
  onStep,
  onClose,
  className,
}: {
  ref?: Ref<HTMLDivElement>
  label: string
  field: RefObject<HTMLInputElement | null>
  query: string
  count: number
  /** The match shown, counted from 0. */
  current: number
  /** Still looking, with nothing found so far. */
  searching?: boolean
  onQuery: (query: string) => void
  onStep: (direction: 1 | -1) => void
  onClose: () => void
  /** Places the bar, where something else covers the top of what it searches. */
  className?: string
}) {
  useLanguage()
  return (
    <div
      ref={ref}
      className={cn(
        'chat-find-bar absolute top-2 right-3 z-5 flex items-center gap-1 w-[420px] max-w-[calc(100%_-_24px)] m-0 p-1 rounded-(--radius-m) bg-raised [box-shadow:var(--shadow-float)] [&_.search-input]:flex-1 [&_.search-input]:min-w-0 [&_.search-input]:bg-transparent! [&_.search-input]:border-transparent! [&_.search-input]:ring-0! [&_.search-input]:shadow-none',
        className,
      )}
      role="search"
      data-appear="arriving"
    >
      <SearchInput
        ref={field}
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onClear={() => onQuery('')}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            onStep(event.shiftKey ? -1 : 1)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}
      />
      <span
        className="chat-find-count min-w-[44px] text-right whitespace-nowrap muted text-muted-foreground small text-caption"
        aria-live="polite"
      >
        {query.trim()
          ? count
            ? t('{0} of {1}', { '0': current + 1, '1': count })
            : searching
              ? t('Searching…')
              : t('No results')
          : ''}
      </span>
      <Button
        variant="ghost"
        size="icon-xs"
        className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
        aria-label={t('Previous match')}
        title={t('Previous (⇧Enter)')}
        disabled={!count}
        onClick={() => onStep(-1)}
      >
        <ChevronUp size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
        aria-label={t('Next match')}
        title={t('Next (Enter)')}
        disabled={!count}
        onClick={() => onStep(1)}
      >
        <ChevronDown size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="ghost bg-transparent border-transparent hover:bg-hover popup-open:bg-hover icon size-(--action-size) flex-none justify-center small-icon"
        aria-label={t('Close find')}
        title={t('Close (Esc)')}
        onClick={onClose}
      >
        <X size={14} />
      </Button>
    </div>
  )
}
