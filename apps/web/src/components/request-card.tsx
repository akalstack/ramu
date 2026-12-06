import { useId, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { ChevronRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'

/**
 * The layout every card that asks the person something uses (an approval, a thread to start): an icon and a plain
 * question, the item's own name in bold, small fact chips, a short summary, the full request behind Show details, and
 * the actions, the primary one first. Once answered, `RequestCardDone` replaces it with one line.
 */
export function RequestCard({
  icon,
  question,
  subject,
  facts,
  children,
  details,
  actions,
  footer,
  className,
  ...rest
}: {
  icon: ReactNode
  question: ReactNode
  subject?: ReactNode
  facts?: ReactNode
  /** The summary: at most a few lines, or a code block for a command. */
  children?: ReactNode
  details?: ReactNode
  actions?: ReactNode
  /** Under the actions: a status or an error. */
  footer?: ReactNode
  className?: string
} & Omit<React.HTMLAttributes<HTMLElement>, 'children'>) {
  return (
    <section
      className={cn('rounded-(--radius-m) bg-fill p-[12px_14px] flex flex-col gap-2 min-w-0', className)}
      {...rest}
    >
      <header className="flex min-w-0 items-start gap-2">
        <span
          className="mt-px flex size-[18px] flex-none items-center justify-center text-muted-foreground"
          aria-hidden
        >
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="m-0 text-control font-normal text-muted-foreground [overflow-wrap:anywhere]">{question}</h3>
          {subject && <p className="m-0 font-semibold text-foreground [overflow-wrap:anywhere]">{subject}</p>}
        </div>
      </header>
      {facts && <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 pl-[26px]">{facts}</ul>}
      {children && <div className="min-w-0 pl-[26px]">{children}</div>}
      {details && <div className="pl-[26px]">{details}</div>}
      {actions && <div className="flex flex-wrap items-center gap-1.5 pl-[26px] pt-0.5">{actions}</div>}
      {footer && <div className="pl-[26px]">{footer}</div>}
    </section>
  )
}

/** One fact about the request as a small chip: the project, the checkout, the model. */
export function FactChip({ icon, children, title }: { icon?: ReactNode; children: ReactNode; title?: string }) {
  return (
    <li
      className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full bg-hover px-2 py-px text-caption text-muted-foreground"
      title={title}
    >
      {icon && (
        <span className="flex flex-none [&_svg]:size-3" aria-hidden>
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate">{children}</span>
    </li>
  )
}

/** A command or other code in a request card: monospace, wrapped, at most a few lines unless `scroll` lets it grow. */
export function RequestCode({ children, scroll = false }: { children: string; scroll?: boolean }) {
  return (
    <pre
      className={cn(
        'm-0 rounded-(--radius-s) bg-(--code-bg) p-[6px_9px] font-mono text-caption whitespace-pre-wrap [overflow-wrap:anywhere] text-soft',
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
