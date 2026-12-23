import type { MouseEvent, ReactNode } from 'react'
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

/** The one fill under the pointer. It covers a row whole, its line and status with it, never the title alone. */
const HOVER = 'rounded-(--radius-row) hover:bg-hover'

/** The part of a row's first line that opens it: the title and all that is said beside it. */
const TRIGGER =
  'group/row h-7 min-h-7 min-w-0 flex-1 justify-start gap-2 rounded-(--radius-row) px-2 py-0 text-control font-normal hover:bg-transparent aria-expanded:bg-transparent'

/** Where the words under a row's title start and end: under the title, and in line with the time at the right. */
const UNDER = 'pr-2 pl-8'

/** The plain surface of what waits on the person, so a card in a transcript always means it needs them. */
const ASKS = 'my-2 rounded-(--radius-m) bg-fill p-1.5'

/** Says a row opens, turning as it does. */
function Caret() {
  return (
    <ChevronRight
      size={13}
      aria-hidden="true"
      className="caret flex-none text-(--text-3) [transition:transform_0.15s_var(--ease)] group-aria-expanded/row:rotate-90"
    />
  )
}

/**
 * The one compact row every card in a transcript is drawn as, like a started sub-agent's: a status glyph (or the mark
 * of what it is), the state word, a one-line title and quiet words; at the right what belongs to it, its actions and
 * the caret. Everything else is `children`, folded until the row is opened. `line` is what must be read without opening
 * it: a question, or why something failed. The row has no surface of its own unless it `asks`; what is still going
 * reads at full strength, what has settled reads quieter.
 *
 * A row is one block: the pointer's fill covers its title, line and status alike, and pressing any of them opens it.
 * Opened, or with something to fill in or look at `below`, it takes no fill, since that would turn it into a large card.
 */
export function TranscriptRow({
  label,
  role = 'group',
  glyph,
  icon,
  lead,
  linked = false,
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
  status,
  children,
  onPress,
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
  /** What happened, before the title and quieter than it, so a long title never cuts it off. */
  lead?: string
  /** The title is itself a link, so only the caret is the button that opens the row; a press beside them opens it too. */
  linked?: boolean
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
  /** Where the row itself stands, such as queued, with its actions: the block's last line, open or closed. */
  status?: ReactNode
  children?: ReactNode
  /** What pressing a row without `children` does. */
  onPress?: () => void
  /** The data the folded part shows, so Find in conversation can look inside it. */
  holds?: unknown
  /** Names the fold in the conversation, so it stays as the person left it. */
  memoryKey?: string
  startsOpen?: boolean
  onOpenChange?: (open: boolean) => void
} & Record<`data-${string}`, string | undefined>) {
  const [open, setOpen] = useRememberedOpen(memoryKey, startsOpen)
  const foldable = !!children
  const unfolded = foldable && open
  const toggle = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The title is the button; the line and status under it take the press too, except on their own links and buttons or
  // while text in them is selected. A menu or dialog the row opened reports its clicks here from elsewhere in the page.
  const pressUnder = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element
    if (target.closest('button, a, input, textarea') || !event.currentTarget.contains(target)) return
    if (!window.getSelection()?.isCollapsed) return
    event.currentTarget.querySelector<HTMLElement>('[data-row-trigger]')?.click()
  }
  const stateWord = state && (
    <span className={cn('flex-none text-caption font-medium', TONE[state.tone])} data-row-state="">
      {state.text}
    </span>
  )
  const words = (
    <>
      <span
        className="grid w-4 flex-none place-items-center text-muted-foreground [&>svg]:size-3.5!"
        aria-hidden="true"
      >
        {glyph ? <StatusGlyph status={glyph} label={null} /> : icon}
      </span>
      {(lead || stateWord) && (
        <span className="flex flex-none items-center gap-1.5 text-caption font-normal text-(--text-3)">
          {lead ? <span data-row-lead="">{lead}</span> : stateWord}
          <span aria-hidden="true">·</span>
        </span>
      )}
      <span
        className={cn(
          'min-w-0 truncate',
          ongoing ? 'font-medium text-foreground' : 'font-normal text-muted-foreground',
          unfolded && 'group-hover/row:text-foreground',
        )}
        title={titleText}
        data-row-title=""
      >
        {title}
      </span>
      {lead && stateWord}
      {foldable &&
        (linked ? (
          <CollapsibleTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="group/row -ml-1 flex-none aria-expanded:bg-transparent"
                aria-label={label}
              />
            }
            data-row-trigger=""
          >
            <Caret />
          </CollapsibleTrigger>
        ) : (
          <Caret />
        ))}
      {note && (
        <span
          className="min-w-0 shrink-[4] truncate text-caption text-(--text-3) has-data-thread-project:min-w-14"
          data-row-note=""
        >
          {note}
        </span>
      )}
    </>
  )
  return (
    <Collapsible
      render={<section role={role} aria-label={label} />}
      className={cn('min-w-0 text-control', asks && ASKS)}
      open={unfolded}
      onOpenChange={toggle}
      data-transcript-card=""
      {...(ongoing ? { 'data-ongoing': '' } : {})}
      {...(asks ? { 'data-asks': '' } : {})}
      {...data}
    >
      <div
        className={cn(!unfolded && !below && HOVER)}
        onClick={(foldable && !open) || onPress ? pressUnder : undefined}
        data-row-block=""
      >
        {/* Words end 8px from the fill's edge, as the line's under them do. A plain button brings that room itself; a filled one takes `mr-2`. */}
        <div className={cn(LINE, !actions && !menu && 'pr-2')} onClick={linked && open ? pressUnder : undefined}>
          {foldable && !linked ? (
            <CollapsibleTrigger render={<Button variant="ghost" className={TRIGGER} />} data-row-trigger="">
              {words}
            </CollapsibleTrigger>
          ) : onPress ? (
            <Button variant="ghost" className={TRIGGER} onClick={onPress} data-row-trigger="">
              {words}
            </Button>
          ) : (
            <div className={cn(LINE, 'flex-1 px-2')}>{words}</div>
          )}
          {aside && (
            <span className="flex flex-none items-center gap-2 text-caption text-muted-foreground">{aside}</span>
          )}
          {actions && <span className="flex flex-none items-center gap-1 empty:hidden">{actions}</span>}
          {menu}
        </div>
        {line && !(line.preview && unfolded) && (
          <p
            className={cn('m-0 truncate pb-1.5 text-caption', UNDER, TONE[line.tone])}
            title={typeof line.text === 'string' ? line.text : undefined}
            data-row-line=""
          >
            {line.text}
          </p>
        )}
        {below && <div className={cn('min-w-0 pt-0.5 pb-2', UNDER)}>{below}</div>}
        {foldable && (
          <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={holds}>
            <div className={cn('flex min-w-0 flex-col items-start gap-1.5 pt-0.5 pb-2.5 [&>*]:max-w-full', UNDER)}>
              {children}
            </div>
          </FoldPanel>
        )}
        {status && (
          <div className={cn('min-w-0 pb-1', UNDER)} data-row-status="">
            {status}
          </div>
        )}
      </div>
    </Collapsible>
  )
}

/**
 * Rows that came together, as sub-agents started together are: one quiet line that says what they are, then the rows
 * under it along one rule. With `folds` the line opens and closes them, closed at first.
 */
export function TranscriptRowGroup({
  label,
  icon,
  title = label,
  note,
  aside,
  asks = false,
  actions,
  folds,
  children,
  ...data
}: {
  label: string
  icon?: ReactNode
  title?: ReactNode
  note?: ReactNode
  /** What a closed group must still say, at the right. */
  aside?: ReactNode
  /** Something in it waits on the person, so the group sits on one card. */
  asks?: boolean
  actions?: ReactNode
  /** The name its open state is kept under in the conversation, and the data its rows show, for Find. */
  folds?: { memoryKey: string; holds: unknown }
  children: ReactNode
} & Record<`data-${string}`, string | undefined>) {
  const [open, setOpen] = useRememberedOpen(folds?.memoryKey)
  const words = (
    <>
      {icon && (
        <span className="grid w-4 flex-none place-items-center [&>svg]:size-3.5!" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate" title={typeof title === 'string' ? title : undefined}>
        {title}
      </span>
      {folds && <Caret />}
      {note ? (
        <span className="min-w-0 flex-1 truncate text-caption text-(--text-3)">{note}</span>
      ) : (
        <span className="flex-1" />
      )}
      {aside && <span className="flex flex-none items-center gap-2 text-caption">{aside}</span>}
    </>
  )
  const rows = <div className="ml-4 flex flex-col [border-left:1px_solid_var(--line)] pl-1">{children}</div>
  return (
    <Collapsible
      render={<section role="group" aria-label={label} />}
      className={cn('min-w-0 text-control', asks && ASKS)}
      open={!folds || open}
      onOpenChange={setOpen}
      data-transcript-card=""
      {...(asks ? { 'data-asks': '' } : {})}
      {...data}
    >
      <div className={cn(LINE, 'text-muted-foreground', folds ? HOVER : 'pl-2', !folds && !actions && 'pr-2')}>
        {folds ? (
          <CollapsibleTrigger
            render={
              <Button variant="ghost" className={cn(TRIGGER, 'text-muted-foreground hover:text-muted-foreground')} />
            }
          >
            {words}
          </CollapsibleTrigger>
        ) : (
          words
        )}
        {actions && <span className="flex flex-none items-center gap-1">{actions}</span>}
      </div>
      {folds ? (
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={folds.holds}>
          {rows}
        </FoldPanel>
      ) : (
        rows
      )}
    </Collapsible>
  )
}
