import type { ReactNode } from 'react'
import { cn } from 'cn'
import { TONE_TEXT } from './tone'

/**
 * A strip across the top of an editor, diff or terminal pane: why it can't load, or a change on disk to deal with
 * before going on. A failure is plain red text; a warning sits on the quiet surface with a thin amber line with its actions inline.
 */
export function PaneBanner({
  tone,
  children,
  className,
}: {
  tone: 'warn' | 'bad'
  children: ReactNode
  className?: string
}) {
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn(
        'flex items-center gap-2 px-3 py-[7px] text-control [&_button]:px-2 [&_button]:py-0.5 [&_button]:text-control',
        tone === 'warn' && 'bg-fill shadow-[inset_2px_0_0_var(--need)]',
        TONE_TEXT[tone],
        className,
      )}
    >
      {children}
    </div>
  )
}
