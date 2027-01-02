import { SummaryDisclosureButton } from '@/components/summary-disclosure-button'
import { useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker'
import { ChevronDown, ChevronRight } from '@/icons'
import type { Inside } from '@ramu/shared/chat/openFolds'
import { useFold } from '../lib/openRows'
import { CARET_CLASS, TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'

const NOTHING: readonly Inside[] = []

const LABEL_CLASS = {
  asks: 'flex-none text-need tabular-nums',
  quiet: 'flex-none text-muted-foreground tabular-nums',
}

/** "Worked for 35s": the run's steps fold into one line once it is done; the answer stays visible. */
export function TurnSummary({
  label,
  asks = false,
  hint,
  detail,
  memoryKey,
  inside = NOTHING,
  before,
  clockRef,
  holds,
  events,
  children,
}: {
  label: string
  /** The turn stands still until the person answers. */
  asks?: boolean
  /** What the turn's time leaves out, shown on hover. */
  hint?: string
  /** What the steps did, in a few words ("Ran 6 commands, changed 3 files"), quieter beside the label. */
  detail?: string
  /** Names it for the conversation, so it stays open or shut as the reader left it when its row is drawn again. */
  memoryKey?: string
  /** The disclosures of its steps: one the person opened keeps the steps in view when the turn ends. */
  inside?: readonly Inside[]
  /** Names it may have gone by earlier (see `useFold`). */
  before?: readonly string[]
  /** Set while this line counts the running turn's time. */
  clockRef?: (element: Element | null) => void
  /** What a link looks through to know whether to open it (see `FoldPanel`). */
  holds?: () => unknown
  /** The steps it folds, so Find opens it for a match in one. */
  events?: unknown
  /** Its steps; as a function they are made only once it opens. */
  children: React.ReactNode | (() => React.ReactNode)
  sourceIndex?: number
}) {
  useLanguage()
  const [open, setOpen] = useFold(memoryKey === undefined ? [] : [memoryKey], inside, before)
  return (
    <Collapsible
      ref={clockRef}
      open={open}
      onOpenChange={setOpen}
      className={open ? 'turn-summary flex flex-col open' : 'turn-summary flex flex-col'}
    >
      <CollapsibleTrigger render={<Marker render={<SummaryDisclosureButton />} />}>
        <MarkerContent title={hint} className={LABEL_CLASS[asks ? 'asks' : 'quiet']}>
          {label}
        </MarkerContent>
        {detail ? (
          <MarkerContent className="min-w-0 truncate text-muted-foreground/70 before:mr-1.5 before:content-['·']">
            {detail}
          </MarkerContent>
        ) : null}
        <MarkerIcon>
          {open ? (
            <ChevronDown size={14} className={CARET_CLASS} />
          ) : (
            <ChevronRight size={14} className={CARET_CLASS} />
          )}
        </MarkerIcon>
      </CollapsibleTrigger>
      <FoldPanel holds={holds} events={events} className={`turn-summary-panel ${TOOL_DISCLOSURE_PANEL_CLASS}`}>
        <div className="turn-summary-body flex flex-col gap-2 pt-2">
          {typeof children === 'function' ? <Drawn draw={children} /> : children}
        </div>
      </FoldPanel>
    </Collapsible>
  )
}

/** Runs `draw` when it is itself drawn, which inside a closed fold is not until it opens. */
export function Drawn({ draw }: { draw: () => React.ReactNode }) {
  return draw()
}

/**
 * "Working for 12s" at the top of a turn still running, drawn as the summary it becomes: when the turn ends the
 * same line reads "Worked for 38s" and the steps under it fold, so nothing above the answer moves. It does not shimmer:
 * the working line at the end of the turn does, and two moving lines would compete.
 */
export function TurnRunning({
  label,
  asks = false,
  hint,
  clockRef,
}: {
  label: string
  asks?: boolean
  hint?: string
  clockRef?: (element: Element | null) => void
}) {
  useLanguage()
  return (
    // A count read out every second would drown everything else.
    <div
      ref={clockRef}
      title={hint}
      className="turn-summary flex flex-col"
      role="status"
      aria-live={clockRef ? 'off' : undefined}
    >
      <Marker render={<SummaryDisclosureButton tabIndex={-1} className="pointer-events-none" />}>
        <MarkerContent className={LABEL_CLASS[asks ? 'asks' : 'quiet']}>{label}</MarkerContent>
      </Marker>
    </div>
  )
}
