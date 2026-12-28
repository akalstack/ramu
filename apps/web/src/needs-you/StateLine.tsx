import { cn } from 'cn'
import { createContext, use, useRef, type ReactNode } from 'react'
import { ChevronDown, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { t, useLanguage } from '../i18n'

/** What the strip puts at the end of the line it shows: how many more there are. */
export const StateLineEnd = createContext<ReactNode>(null)

const WORDS_CLASS = 'block min-w-0 truncate text-start text-muted-foreground'

/**
 * One state of a thread on one line: an icon, its words and its action. The words are one run of text that is cut short
 * before the action is, so a long name never pushes the action out. `details` opens from the words, over the
 * conversation, so opening it moves nothing.
 */
export function StateLine({
  icon,
  title,
  detail,
  tooltip,
  details,
  actions,
  onDismiss,
  dismissing,
  ...data
}: {
  icon: ReactNode
  title: string
  detail?: ReactNode
  tooltip?: string
  /** The rest of it: a whole error, or the choices that do not fit the line. */
  details?: ReactNode
  actions?: ReactNode
  onDismiss?: () => void
  dismissing?: boolean
} & { [attribute: `data-${string}`]: string | undefined }) {
  useLanguage()
  const line = useRef<HTMLDivElement>(null)
  const end = use(StateLineEnd)
  const words = (
    <span className={WORDS_CLASS}>
      <span className="font-medium text-foreground">{title}</span>
      {detail ? <> · {detail}</> : null}
    </span>
  )
  return (
    <div
      ref={line}
      className={cn(
        'flex min-h-7 min-w-0 items-center gap-2 rounded-(--radius-s) px-1 text-caption',
        details && 'row-fill',
      )}
      data-state-line=""
      {...data}
    >
      <span className="flex size-3.5 flex-none items-center justify-center text-muted-foreground" aria-hidden="true">
        {icon}
      </span>
      {details ? (
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="xs"
                className="row-main h-6 min-h-6 min-w-0 flex-1 justify-start gap-1 px-1 py-0 text-caption font-normal -ms-1"
                title={tooltip}
              />
            }
          >
            {words}
            <ChevronDown size={12} className="flex-none text-muted-foreground" aria-hidden="true" />
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            anchor={line}
            className="w-(--anchor-width) max-h-[min(50vh,var(--available-height))] gap-1.5 overflow-y-auto text-caption"
            aria-label={title}
          >
            {details}
          </PopoverContent>
        </Popover>
      ) : (
        <span className="min-w-0 flex-1" title={tooltip}>
          {words}
        </span>
      )}
      {actions ? <span className="flex max-w-[60%] flex-none items-center gap-1">{actions}</span> : null}
      {onDismiss && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="flex-none"
          disabled={dismissing}
          aria-label={t('Dismiss')}
          title={t('Dismiss')}
          onClick={onDismiss}
        >
          <X size={13} />
        </Button>
      )}
      {end}
    </div>
  )
}

/** A long text of a state, in full. */
export function StateText({ children }: { children: string }) {
  return (
    <p className="m-0 whitespace-pre-wrap text-caption text-muted-foreground [overflow-wrap:anywhere]">{children}</p>
  )
}
