import { cn } from 'cn'
import { LoadingDots } from '@/components/loading-dots'
import { t, useLanguage } from '../i18n'
import { useLoadingDelay } from '../lib/useLoadState'

/**
 * A true first load under the one loading rule (`useLoadState`): nothing for `LOADING_DELAY_MS`, then one quiet line.
 * It never draws the shape of content that has not arrived, so nothing jumps when it does.
 */
export function LoadingLine({ label, className }: { label?: string; className?: string }) {
  useLanguage()
  const shown = useLoadingDelay(true)
  const text = label ?? t('Loading…')
  if (!shown) return <span role="status" className="sr-only" aria-label={text} />
  return (
    <div
      role="status"
      className={cn('flex min-w-0 items-center justify-center gap-2 p-3 text-caption text-muted-foreground', className)}
    >
      <LoadingDots />
      <span className="truncate">{text}</span>
    </div>
  )
}
