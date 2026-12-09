import type { ReactNode } from 'react'
import { ChevronRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useRememberedOpen } from '../lib/openRows'
import { TOOL_CARD_CLASS, TOOL_DISCLOSURE_PANEL_CLASS, TOOL_SECTION_LABEL_CLASS } from '../styles'

/**
 * A request once settled (an approval, a form, a secret, a question, a settings or tool card): one quiet line saying
 * what it was and how it ended, which opens like a tool row to everything it asked. `actions` stay on the line, such as
 * Forget or Undo.
 */
export function ResolvedRequestRow({
  openKey,
  icon,
  text,
  title,
  actions,
  className = '',
  data,
  children,
}: {
  /** Remembers the row open for the conversation, as tool rows do. */
  openKey: string
  icon: ReactNode
  text: ReactNode
  title?: string
  actions?: ReactNode
  className?: string
  /** `data-*` attributes other parts of the view find the row by. */
  data?: Record<`data-${string}`, string>
  children: ReactNode
}) {
  const [open, setOpen] = useRememberedOpen(openKey)
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      {...data}
      className={`resolved-request text-caption text-muted-foreground ${className}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              className="h-auto min-w-0 flex-1 justify-start gap-2 px-0 py-0.5 text-caption font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent"
            />
          }
        >
          <span className="flex flex-none" aria-hidden>
            {icon}
          </span>
          <span className="min-w-0 flex-initial truncate text-left" title={title}>
            {text}
          </span>
          <ChevronRight
            size={12}
            aria-hidden
            className={`caret flex-none text-muted-foreground [transition:transform_0.15s_var(--ease)] ${open ? 'rotate-90' : ''}`}
          />
        </CollapsibleTrigger>
        {actions}
      </div>
      <CollapsibleContent className={TOOL_DISCLOSURE_PANEL_CLASS}>
        <div className={TOOL_CARD_CLASS}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One labelled part of a resolved request's detail, ruled off from the part above it. */
export function ResolvedSection({
  label,
  children,
  first = false,
}: {
  label?: ReactNode
  children: ReactNode
  first?: boolean
}) {
  return (
    <div className={`space-y-1 p-[8px_12px_10px] ${first ? '' : 'border-t border-border'}`}>
      {label && <span className={`block ${TOOL_SECTION_LABEL_CLASS}`}>{label}</span>}
      {children}
    </div>
  )
}

export const RESOLVED_TEXT_CLASS = 'm-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-caption text-muted-foreground'
