import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { Button } from './desktop-button'

/**
 * A transcript summary ("Changed 4 files · 35s ›") stays quiet: one muted line, with no rule under it. It shares the app
 * button's focus, keyboard and disabled behavior.
 */
export function SummaryDisclosureButton({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      type="button"
      variant="ghost"
      className={cn(
        className,
        'h-auto min-h-6 w-full cursor-default justify-start gap-1.5 rounded-none border-0 bg-transparent p-0 text-left text-[length:var(--font-chat)] font-normal text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent active:translate-y-0 disabled:cursor-default',
      )}
    />
  )
}
