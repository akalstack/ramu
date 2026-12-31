import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { runsOnText, type RunsOn } from '@ramu/shared/chat/threadCard'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import type { StatusKind } from '@ramu/shared/tokens'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ASKS_SURFACE } from '@/components/request-card'
import { StatusGlyph } from '@/components/status-glyph'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronRight } from '@/icons'
import { useAskOnScreen } from '../needs-you/asksOnScreen'
import { useRememberedOpen } from '../views/agent/lib/openRows'
import { FoldPanel } from './FoldPanel'
import { ModelPart } from './ModelMark'
import { t } from '../i18n'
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
const HOVER = 'row-over rounded-(--radius-row) hover:bg-hover'

/** The part of a row's first line that opens it: the title and all that is said beside it. */
const TRIGGER =
  'group/row h-7 min-h-7 min-w-0 flex-1 justify-start gap-2 rounded-(--radius-row) px-2 py-0 text-control font-normal hover:bg-transparent'

/** Where the words under a row's title start and end: under the title, and in line with the time at the right. */
const UNDER = 'pr-2 pl-8'

/** What waits on the person, on the surface every card that asks has. */
const ASKS = `my-1.5 ${ASKS_SURFACE}`

/** Something to open or keep: a light border and nothing else. Every card that asks for nothing takes this surface. */
export const CARD_SURFACE = 'my-1 rounded-(--radius-m) border border-(--line)'

/** What is in a card. It reaches the border on every side, with the card's own corners inside it. */
export const CARD_BLOCK = 'rounded-[calc(var(--radius-m)-1px)] p-1'

/** A card that a press anywhere opens: the fill under the pointer and the keyboard's ring both take the card's shape. */
const CARD_OPENS =
  'row-over hover:bg-hover has-[[data-row-trigger]:focus-visible]:ring-2 has-[[data-row-trigger]:focus-visible]:ring-ring has-[[data-row-trigger]:focus-visible]:ring-inset [&_[data-row-trigger]:focus-visible]:border-transparent [&_[data-row-trigger]:focus-visible]:ring-0 [&_[data-row-trigger]:focus-visible]:outline-none'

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
 * Everything a transcript says beside messages and tools is drawn as this one row, and its shape says what it is:
 * - `asks`: a card with a border and a fill, with one main button. It waits on the person.
 * - `card`: a quiet card with a light border, which a press anywhere opens (`onPress`). A thread, a routine, a file.
 * - neither: a small grey line. Something that happened.
 *
 * A card says its title first and its state at the right, then a second line that begins with what it is (`meta`). One
 * that `asks` has its state first on that line, and what it asks (`below`) takes the card's whole width. A
 * line says what happened (`lead`) or its state before the title. `line` is what must be read without opening it: a
 * question, or why something failed. `children` is the rest, folded until opened. What is still going reads at full
 * strength, what has settled reads quieter.
 *
 * A line is one block: the pointer's fill covers its title, line and status alike, and pressing any of them opens it.
 * Opened, it takes no fill. A card, or a row with something to fill in or look at `below`, is pressed at its title and
 * the lines under it only: what it holds is there to be read, selected and answered.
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
  asksFor,
  card = false,
  meta,
  runs,
  beside,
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
  /** The other thread it asks for (`askKey`), so Next does not point to it while it is on screen. */
  asksFor?: string
  /** It is something to open, on a quiet card. */
  card?: boolean
  /** A card's second line, beginning with what it is: "Thread", "ramu", "52m". Empty parts are left out. */
  meta?: readonly ReactNode[]
  /** What it runs on, at the end of that line (a line's own, without a card): the first thing left out without room. */
  runs?: RunsOn | null
  /** Counts that belong to a card's title and stay whole beside it, such as changed lines. */
  beside?: ReactNode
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
  /** What pressing a card does, or a line without `children`. */
  onPress?: () => void
  /** The data the folded part shows, so Find in conversation can look inside it. */
  holds?: unknown
  /** Names the fold in the conversation, so it stays as the person left it. */
  memoryKey?: string
  startsOpen?: boolean
  onOpenChange?: (open: boolean) => void
} & Record<`data-${string}`, string | undefined>) {
  const [open, setOpen] = useRememberedOpen(memoryKey, startsOpen)
  const boxed = asks || card
  const foldable = !!children
  // A card that opens something keeps its press for that; a button of its own unfolds the rest.
  const opens = !!onPress && (boxed || !foldable)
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
      {!boxed && (lead || stateWord) && (
        <span className="flex flex-none items-center gap-1.5 text-caption font-normal text-(--text-3)">
          {lead ? <span data-row-lead="">{lead}</span> : stateWord}
          <span aria-hidden="true">·</span>
        </span>
      )}
      <span
        className={cn(
          'min-w-0 truncate',
          asks || ongoing ? 'font-medium text-foreground' : 'font-normal text-muted-foreground',
          unfolded && 'group-hover/row:text-foreground',
        )}
        title={titleText}
        data-row-title=""
      >
        {title}
      </span>
      {boxed && beside && <span className="flex flex-none items-center gap-2 text-caption">{beside}</span>}
      {!boxed && lead && stateWord}
      {foldable &&
        !(boxed && opens) &&
        (linked ? (
          <CollapsibleTrigger
            render={<Button variant="ghost" size="icon-xs" className="group/row -ml-1 flex-none" aria-label={label} />}
            data-row-trigger=""
          >
            <Caret />
          </CollapsibleTrigger>
        ) : (
          <Caret />
        ))}
      {!boxed && note && (
        <span
          className="min-w-0 shrink-[4] truncate text-caption text-(--text-3) has-data-thread-project:min-w-14"
          data-row-note=""
        >
          {note}
        </span>
      )}
      {!boxed && runs && <ModelPart runs={runs} dot={!!note} />}
    </>
  )
  const details = foldable && boxed && opens && (
    <CollapsibleTrigger
      render={
        <Button
          variant="ghost"
          size="icon-xs"
          className="group/row flex-none"
          aria-label={t('Details of {0}', { 0: titleText ?? label })}
          title={t('Details')}
        />
      }
      data-row-details=""
    >
      <Caret />
    </CollapsibleTrigger>
  )
  const parts = boxed ? [asks && stateWord, ...(meta ?? []), note].filter(Boolean) : []
  const block = useRef<HTMLDivElement>(null)
  useAskOnScreen(block, asks, { thread: asksFor, form: !!below })
  const belowHadFocus = useRef(false)
  const hasBelow = !!below
  // A form that closes with the keyboard in it, as one does once answered, leaves it on the row rather than nowhere.
  useLayoutEffect(() => {
    if (hasBelow || !belowHadFocus.current) return
    belowHadFocus.current = false
    if (document.activeElement && document.activeElement !== document.body) return
    block.current?.querySelector<HTMLElement>('[data-row-trigger]')?.focus({ preventScroll: true })
  }, [hasBelow])
  // The part a press opens. It leaves out what the row holds, except on a plain line, which is one block.
  const apart = boxed || hasBelow
  const pressable = {
    onClick: opens || (foldable && !open) ? pressUnder : undefined,
    'data-row-block': '',
  }
  return (
    <Collapsible
      render={<section role={role} aria-label={label} />}
      className={cn('min-w-0 text-control', asks ? ASKS : card && CARD_SURFACE)}
      open={unfolded}
      onOpenChange={toggle}
      data-transcript-card=""
      {...(ongoing ? { 'data-ongoing': '' } : {})}
      {...(asks ? { 'data-asks': '' } : card ? { 'data-card': '' } : {})}
      {...data}
    >
      <div ref={block} className={cn(!apart && !unfolded && HOVER)} {...(apart ? {} : pressable)}>
        <div className={cn(boxed && [CARD_BLOCK, opens && CARD_OPENS])} {...(apart ? pressable : {})}>
          {/* Words end 8px from the fill's edge, as the line's under them do. A plain button brings that room itself; a filled one takes `mr-2`. */}
          <div
            className={cn(LINE, !actions && !menu && !details && 'pr-2')}
            onClick={linked && open ? pressUnder : undefined}
          >
            {opens ? (
              <Button variant="ghost" className={TRIGGER} onClick={onPress} data-row-trigger="">
                {words}
              </Button>
            ) : foldable && !linked ? (
              <CollapsibleTrigger render={<Button variant="ghost" className={TRIGGER} />} data-row-trigger="">
                {words}
              </CollapsibleTrigger>
            ) : (
              <div className={cn(LINE, 'flex-1 px-2')}>{words}</div>
            )}
            {boxed && !asks && stateWord}
            {!boxed && aside && (
              <span className="flex flex-none items-center gap-2 text-caption text-muted-foreground">{aside}</span>
            )}
            {actions && <span className="flex flex-none items-center gap-1 empty:hidden">{actions}</span>}
            {menu}
            {details}
          </div>
          {boxed && (parts.length > 0 || runs || aside) && (
            <div
              className={cn('flex min-w-0 items-center gap-2 pb-1.5 text-caption text-muted-foreground', UNDER)}
              title={runs ? runsOnText(runs) : undefined}
              data-row-meta=""
            >
              <span className="flex min-w-0 items-center">
                {parts.map((part, index) => (
                  // A part squeezed to nothing takes its separator with it.
                  <span
                    key={index}
                    className={cn('flex items-center', index ? 'min-w-0 overflow-hidden' : 'flex-none')}
                  >
                    {index > 0 && (
                      <span className="flex-none" aria-hidden="true">
                        &nbsp;·&nbsp;
                      </span>
                    )}
                    <span className="min-w-0 truncate">{part}</span>
                  </span>
                ))}
                {runs && <ModelPart runs={runs} dot={parts.length > 0} />}
              </span>
              {aside && <span className="flex min-w-0 flex-none items-center gap-2 max-w-3/4">{aside}</span>}
            </div>
          )}
          {line && !(line.preview && unfolded) && (
            <p
              className={cn('m-0 pb-1.5 text-caption', UNDER)}
              title={typeof line.text === 'string' ? line.text : undefined}
            >
              {/* Cut on its own, since the start of a next line would show in the space below. */}
              <span className={cn('block', TONE[line.tone], asks ? 'line-clamp-2' : 'truncate')} data-row-line="">
                {line.text}
              </span>
            </p>
          )}
        </div>
        {below && (
          <div
            className={cn('min-w-0', asks ? 'px-3 pb-3' : ['pt-0.5 pb-2', UNDER, boxed && 'mx-1'])}
            onFocus={() => (belowHadFocus.current = true)}
            onBlur={(event) => {
              // A button turned off as it is pressed loses the keyboard to nothing, which is not leaving the form.
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                belowHadFocus.current = false
            }}
          >
            {below}
          </div>
        )}
        {foldable && (
          <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={holds}>
            <div
              className={cn(
                'flex min-w-0 flex-col items-start gap-1.5 pt-0.5 pb-2.5 [&>*]:max-w-full',
                UNDER,
                boxed && 'mx-1',
              )}
            >
              {children}
            </div>
          </FoldPanel>
        )}
        {status && (
          <div className={cn('min-w-0 pb-1', UNDER, boxed && 'mx-1')} data-row-status="">
            {status}
          </div>
        )}
      </div>
    </Collapsible>
  )
}

/** Words or a button on a card that open what the row holds, as its arrow does. */
export function RowDetailsButton({
  children,
  variant = 'link',
  ...data
}: {
  children: ReactNode
  variant?: 'link' | 'secondary'
} & Record<`data-${string}`, string | undefined>) {
  return (
    <CollapsibleTrigger
      render={
        <Button
          variant={variant}
          size={variant === 'link' ? 'sm' : 'xs'}
          className={variant === 'link' ? 'h-auto min-w-0 shrink p-0 text-caption font-normal' : undefined}
        />
      }
      {...data}
    >
      <span className="min-w-0 truncate">{children}</span>
    </CollapsibleTrigger>
  )
}

/**
 * Rows that came together, as sub-agents started together are: one quiet line that says what they are, then the rows
 * under it along one rule, or `cards` under it on the line's own edge. With `folds` the line opens and closes them,
 * closed at first.
 */
export function TranscriptRowGroup({
  label,
  icon,
  title = label,
  note,
  runs,
  aside,
  asks = false,
  cards = false,
  actions,
  folds,
  children,
  ...data
}: {
  label: string
  icon?: ReactNode
  title?: ReactNode
  note?: ReactNode
  /** What every row runs on, said here instead of on each. */
  runs?: RunsOn | null
  /** What a closed group must still say, at the right. */
  aside?: ReactNode
  /** Something in it waits on the person, so the group sits on one card. */
  asks?: boolean
  /** Its rows are cards of their own. */
  cards?: boolean
  actions?: ReactNode
  /** The name its open state is kept under in the conversation, the data its rows show and their events (see `FoldPanel`). */
  folds?: { memoryKey: string; holds: unknown; events?: unknown }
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
      <span
        className={cn('min-w-0 truncate', asks && 'font-medium text-foreground')}
        title={typeof title === 'string' ? title : undefined}
      >
        {title}
      </span>
      {folds && <Caret />}
      {note && <span className={cn('min-w-0 truncate text-caption text-(--text-3)', !runs && 'flex-1')}>{note}</span>}
      {runs && <ModelPart runs={runs} dot={!!note} />}
      {(runs || !note) && <span className="flex-1" />}
      {aside && <span className="flex flex-none items-center gap-2 text-caption">{aside}</span>}
    </>
  )
  const rows = (
    <div className={cn('flex flex-col', !cards && !asks && 'ml-4 [border-left:1px_solid_var(--line)] pl-1')}>
      {children}
    </div>
  )
  return (
    <Collapsible
      render={<section role="group" aria-label={label} />}
      className={cn('min-w-0 text-control', asks && [ASKS, 'p-1'])}
      open={!folds || open}
      onOpenChange={setOpen}
      data-transcript-card=""
      {...(asks ? { 'data-asks': '' } : cards ? { 'data-card-group': '' } : {})}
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
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={folds.holds} events={folds.events}>
          {rows}
        </FoldPanel>
      ) : (
        rows
      )}
    </Collapsible>
  )
}
