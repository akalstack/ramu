import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { Button } from './desktop-button'

/**
 * A transcript summary ("Changed 4 files · 35s ›") stays quiet: a label the width of its text, with no rule under it, so turn
 * after turn reads as a short list rather than a stack of lines. It shares the app button's focus, keyboard and disabled behavior.
 */
export function SummaryDisclosureButton({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      type="button"
      variant="ghost"
      className={cn(
        className,
        'h-auto min-h-0 w-fit max-w-full cursor-pointer justify-start gap-1.5 rounded-none border-0 bg-transparent px-0 py-1 text-left text-[length:var(--font-chat)] font-normal text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent aria-expanded:bg-transparent active:translate-y-0 disabled:cursor-default',
      )}
    />
  )
}
