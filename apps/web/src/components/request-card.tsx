import { useId, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { ChevronRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Pill } from '@/components/tone'
import { t } from '../i18n'

/*
 * Parts of a card that asks the person something. The approval itself is `ApprovalCard` (approval-card.tsx); these
 * carry its facts, code and details, and `RequestCardDone` is the one quiet line a request leaves once answered.
 */

/** One fact about the request as a small chip: the project, the checkout, the model. */
export function FactChip({ icon, children, title }: { icon?: ReactNode; children: ReactNode; title?: string }) {
  return (
    <li className="flex max-w-full min-w-0">
      <Pill size="caption" icon={icon} title={title}>
        {children}
      </Pill>
    </li>
  )
}

/** A command or other code in a request card: monospace, wrapped, at most a few lines unless `scroll` lets it grow. */
export function RequestCode({ children, scroll = false }: { children: string; scroll?: boolean }) {
  return (
    <pre
      className={cn(
        'm-0 rounded-(--radius-s) bg-(--code-bg) p-[6px_9px] font-mono text-caption whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground',
        scroll && 'max-h-[320px] overflow-auto',
      )}
    >
      {children}
    </pre>
  )
}

/** The full request behind a quiet Show details toggle, scrolling when it is long. */
export function RequestDetails({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        variant="ghost"
        size="xs"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="-ml-1.5 h-6 w-fit gap-1 px-1.5 text-caption text-muted-foreground hover:text-foreground"
      >
        <ChevronRight size={12} aria-hidden className={cn('transition-transform', open && 'rotate-90')} />
        {open ? t('Hide details') : t('Show details')}
      </Button>
      {open && (
        <div id={id} className="max-h-[360px] overflow-auto rounded-(--radius-s) bg-background/40 p-[8px_10px]">
          {children}
        </div>
      )}
    </div>
  )
}

/** A request once answered: one quiet line, with what it did and any follow-up action. */
export function RequestCardDone({
  icon,
  children,
  title,
  actions,
  ...rest
}: {
  icon: ReactNode
  children: ReactNode
  title?: string
  actions?: ReactNode
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'title'>) {
  return (
    <div className="flex min-w-0 items-center gap-2 text-caption text-muted-foreground" role="status" {...rest}>
      <span className="flex flex-none" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 truncate" title={title}>
        {children}
      </span>
      {actions}
    </div>
  )
}
