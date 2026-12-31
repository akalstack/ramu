import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { t, useLanguage } from '../i18n'

/**
 * Opens and closes a folded message, reason or other text in place: a small chevron under it that turns up while open,
 * named by its tooltip. Where a control gives a number ("Show all 171 lines") or stands under a list, it keeps its words.
 */
export function ShowMore({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  useLanguage()
  const label = open ? t('Show less') : t('Show more')
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className="-ml-1.5 self-start text-muted-foreground"
      aria-expanded={open}
      aria-label={label}
      title={label}
      onClick={onToggle}
    >
      <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" />
    </Button>
  )
}
