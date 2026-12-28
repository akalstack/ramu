import { cn } from 'cn'
import { Spinner } from '@/components/ui/spinner'

/** A wait shown inside a button or row whose words already say what is happening, so it is silent to a screen reader. */
export function LoadingIcon({ className }: { className?: string }) {
  return (
    <Spinner
      role="presentation"
      aria-hidden="true"
      aria-label={undefined}
      className={cn('size-3.5 flex-none', className)}
    />
  )
}
