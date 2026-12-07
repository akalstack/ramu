import type { ReactNode } from 'react'
import { cn } from 'cn'
import { InlineAction } from '@/components/inline-action'
import { AlertTriangle, Info } from '@/icons'

/**
 * One line above New thread's composer about where the thread will work: something worth knowing (`info`) or something
 * that went wrong (`warn`), with at most one action that fixes it. Every such line looks the same, lined up with the
 * chips under it, so the person reads it as part of the composer rather than as loose text.
 */
export function StartNotice({
  tone = 'info',
  action,
  children,
}: {
  tone?: 'info' | 'warn'
  action?: { label: string; onSelect: () => void; disabled?: boolean; title?: string }
  children: ReactNode
}) {
  const Icon = tone === 'warn' ? AlertTriangle : Info
  return (
    <p
      role="status"
      className={cn(
        'm-0 flex items-start gap-1.5 px-3 text-caption leading-[1.45]',
        tone === 'warn' ? 'text-need' : 'text-muted-foreground',
      )}
    >
      <Icon size={13} aria-hidden className="mt-[2px] flex-none" />
      <span className="min-w-0">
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
