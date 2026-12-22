import type { ReactNode } from 'react'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import type { StatusKind } from '@ramu/shared/tokens'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronRight } from '@/icons'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { FoldPanel } from './FoldPanel'
import { TOOL_DISCLOSURE_PANEL_CLASS } from '../views/agent/styles'

/** The state word's colour, as the app's own roles. */
export const TONE: Record<ReportTone, string> = {
  good: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
  muted: 'text-muted-foreground',
  accent: 'text-[color:light-dark(var(--primary),var(--accent))]',
}

/** The row's own height, the same as a sub-agent's: a row that changes state or gains an action never moves the rest. */
const LINE = 'flex min-h-7 min-w-0 items-center gap-2'

/** The plain surface of what waits on the person, so a card in a transcript always means it needs them. */
const ASKS = 'my-2 rounded-(--radius-m) bg-fill p-1.5'

/**
 * The one compact row every card in a transcript is drawn as, like a started sub-agent's: a status glyph (or the mark
 * of what it is), the state word, a one-line title and quiet words; at the right what belongs to it, its actions and
 * the caret. Everything else is `children`, folded until the row is opened. `line` is what must be read without opening
 * it: a question, or why something failed. The row has no surface of its own unless it `asks`; what is still going
 * reads at full strength, what has settled reads quieter.
 */
export function TranscriptRow({
  label,
  role = 'group',
  glyph,
  icon,
  state,
  title,
  titleText = typeof title === 'string' ? title : undefined,
  note,
  ongoing = false,
  asks = false,
  line,
  aside,
  actions,
  menu,
  below,
  children,
  holds,
  memoryKey,
  startsOpen = false,
  onOpenChange,
  ...data
}: {
  /** What the row is, for assistive tech. */
  label: string
  role?: 'group' | 'note' | 'region' | 'alert' | 'status'
  glyph?: StatusKind
  /** The mark of what the row is, where it has no status of its own. */
  icon?: ReactNode
  state?: { text: string; tone: ReportTone }
  title: ReactNode
  titleText?: string
  note?: ReactNode
  ongoing?: boolean
  /** It waits on the person, so it sits on a card until they decide. Inside a group that asks, the group is the card. */
  asks?: boolean
  /** One quiet line under the title. A `preview` says the start of what the row opens to, so it gives way to it. */
  line?: { text: ReactNode; tone: ReportTone; preview?: boolean }
  /** A pull request, counts, the time. */
  aside?: ReactNode
  actions?: ReactNode
  /** The row's ⋯ menu. */
  menu?: ReactNode
  /** Always shown under the row: a form to answer, or a preview that is the point of the card. */
  below?: ReactNode
  children?: ReactNode
  /** The data the folded part shows, so Find in conversation can look inside it. */
  holds?: unknown
  /** Names the fold in the conversation, so it stays as the person left it. */
  memoryKey?: string
  startsOpen?: boolean
  onOpenChange?: (open: boolean) => void
} & Record<`data-${string}`, string | undefined>) {
  const [open, setOpen] = useRememberedOpen(memoryKey, startsOpen)
  const foldable = !!children
  const words = (
    <>
      <span className="grid w-4 flex-none place-items-center text-muted-foreground [&>svg]:size-3.5" aria-hidden="true">
        {glyph ? <StatusGlyph status={glyph} label={null} /> : icon}
      </span>
      {state && (
        <span className={cn('flex-none text-caption font-medium', TONE[state.tone])} data-row-state="">
          {state.text}
        </span>
      )}
      <span
        className={cn(
          'min-w-0 truncate',
          ongoing ? 'font-medium text-foreground' : 'font-normal text-muted-foreground',
        )}
        title={titleText}
        data-row-title=""
      >
        {title}
      </span>
      {foldable && (
        <ChevronRight
          size={13}
          aria-hidden="true"
          className="caret flex-none text-(--text-3) [transition:transform_0.15s_var(--ease)] group-aria-expanded/row:rotate-90"
        />
      )}
      {note && (
        <span className="min-w-0 shrink-[4] truncate text-caption text-(--text-3)" data-row-note="">
          {note}
        </span>
      )}
    </>
  )
  return (
    <Collapsible
      render={<section role={role} aria-label={label} />}
      className={cn('min-w-0 text-control', asks && ASKS)}
      open={foldable && open}
      onOpenChange={(next) => {
        setOpen(next)
        onOpenChange?.(next)
      }}
      data-transcript-card=""
      {...(ongoing ? { 'data-ongoing': '' } : {})}
      {...(asks ? { 'data-asks': '' } : {})}
      {...data}
    >
      <div className={cn(LINE, 'rounded-(--radius-row) pr-1 hover:bg-hover')}>
        {foldable ? (
          <CollapsibleTrigger
            render={
              <Button
                variant="ghost"
                className="group/row h-7 min-h-7 min-w-0 flex-1 justify-start gap-2 rounded-(--radius-row) px-2 py-0 text-control font-normal hover:bg-transparent aria-expanded:bg-transparent"
              />
            }
          >
            {words}
          </CollapsibleTrigger>
        ) : (
          <div className={cn(LINE, 'flex-1 px-2')}>{words}</div>
        )}
        {aside && <span className="flex flex-none items-center gap-2 text-caption text-muted-foreground">{aside}</span>}
        {actions && <span className="flex flex-none items-center gap-1 empty:hidden">{actions}</span>}
        {menu}
      </div>
      {line && !(line.preview && foldable && open) && (
        <p
          className={cn('m-0 truncate pr-2 pb-1 pl-8 text-caption', TONE[line.tone])}
          title={typeof line.text === 'string' ? line.text : undefined}
          data-row-line=""
        >
          {line.text}
        </p>
      )}
      {below && <div className="min-w-0 pt-0.5 pr-2 pb-2 pl-8">{below}</div>}
      {foldable && (
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={holds}>
          <div className="flex min-w-0 flex-col items-start gap-1.5 pt-0.5 pr-2 pb-2.5 pl-8 [&>*]:max-w-full">
            {children}
          </div>
        </FoldPanel>
      )}
    </Collapsible>
  )
}

/**
 * Rows that came together, as sub-agents started together are: one quiet line that says what they are, then the rows
 * under it along one rule.
 */
export function TranscriptRowGroup({
  label,
  icon,
  title = label,
  note,
  asks = false,
  actions,
  children,
  ...data
}: {
  label: string
  icon?: ReactNode
  title?: ReactNode
  note?: ReactNode
  /** Something in it waits on the person, so the group sits on one card. */
  asks?: boolean
  actions?: ReactNode
  children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  return (
    <section
      className={cn('min-w-0 text-control', asks && ASKS)}
      role="group"
      aria-label={label}
      data-transcript-card=""
      {...(asks ? { 'data-asks': '' } : {})}
      {...data}
    >
      <div className={cn(LINE, 'pr-1 pl-2 text-muted-foreground')}>
        {icon && (
          <span className="grid w-4 flex-none place-items-center [&>svg]:size-3.5" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="min-w-0 truncate" title={typeof title === 'string' ? title : undefined}>
          {title}
        </span>
        {note && <span className="min-w-0 flex-1 truncate text-caption text-(--text-3)">{note}</span>}
        {!note && <span className="flex-1" />}
        {actions && <span className="flex flex-none items-center gap-1">{actions}</span>}
      </div>
      <div className="ml-4 flex flex-col [border-left:1px_solid_var(--line)] pl-1">{children}</div>
    </section>
  )
}
