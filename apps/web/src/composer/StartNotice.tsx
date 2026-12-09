import type { ReactNode } from 'react'
import { cn } from 'cn'
import { InlineAction } from '@/components/inline-action'
import { AlertTriangle, CircleAlert, Info } from '@/icons'

/**
 * One line in New thread's composer tray, above the project and checkout chips: something worth knowing (`info`),
 * something to fix before starting (`warn`) or what went wrong (`bad`), with at most one action that fixes it. Every such
 * line has one shape, so the person reads it as part of the composer; only the icon carries the tone, and the text
 * stays readable.
 */
export function StartNotice({
  tone = 'info',
  action,
  children,
}: {
  tone?: 'info' | 'warn' | 'bad'
  action?: { label: string; onSelect: () => void; disabled?: boolean; title?: string }
  children: ReactNode
}) {
  const Icon = tone === 'bad' ? CircleAlert : tone === 'warn' ? AlertTriangle : Info
  return (
    <p
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn(
        'start-notice m-0 flex min-h-7 items-start gap-2 px-2 py-1 text-caption leading-[1.45]',
        tone === 'info' ? 'text-muted-foreground' : 'text-foreground',
      )}
    >
      <Icon
        size={13}
        aria-hidden
        className={cn(
          'mt-[2px] flex-none',
          tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-need' : 'text-muted-foreground',
        )}
      />
      <span className="min-w-0 break-words">
        {children}
        {action && (
          <>
            {' '}
            <InlineAction disabled={action.disabled} title={action.title} onClick={action.onSelect}>
              {action.label}
            </InlineAction>
          </>
        )}
      </span>
    </p>
  )
}
