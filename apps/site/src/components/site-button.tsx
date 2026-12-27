import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { buttonVariants } from '@/components/ui/button'

/** The site's two button looks, laid over the registry Button: solid, or a quiet translucent fill. */
const TONES = {
  primary: 'bg-action text-action-text hover:bg-action-hover',
  quiet: 'bg-fill text-foreground hover:bg-fill-hover',
} as const
const SIZES = {
  normal: 'h-11 px-[22px] text-[15px]',
  big: 'h-[52px] min-w-[216px] px-[26px] text-[17px]',
} as const

/** A call to action that navigates, styled as a button. */
export function LinkButton({
  tone = 'quiet',
  size = 'normal',
  className,
  ...props
}: ComponentProps<'a'> & { tone?: keyof typeof TONES; size?: keyof typeof SIZES }) {
  return (
    <a
      className={cn(
        buttonVariants(),
        'rounded-full font-bold no-underline focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-foreground focus-visible:outline-solid',
        SIZES[size],
        TONES[tone],
        className,
      )}
      {...props}
    />
  )
}
