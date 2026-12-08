import { SummaryDisclosureButton } from '@/components/summary-disclosure-button'
import { useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker'
import { ChevronDown, ChevronRight } from '@/icons'
import { useRememberedOpen } from '../lib/openRows'
import { CARET_CLASS, TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'

/** "Worked for 35s": the run's steps fold into one line once it is done; the answer stays visible. */
export function TurnSummary({
  label,
  memoryKey,
  children,
}: {
  label: string
  /** Names it for the conversation, so it stays open or shut as the reader left it when its row is drawn again. */
  memoryKey?: string
  children: React.ReactNode
  sourceIndex?: number
}) {
  useLanguage()
  const [open, setOpen] = useRememberedOpen(memoryKey)
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={open ? 'turn-summary flex flex-col open' : 'turn-summary flex flex-col'}
    >
      <CollapsibleTrigger render={<Marker className="w-fit max-w-full" render={<SummaryDisclosureButton />} />}>
        <MarkerContent className="flex-none text-muted-foreground">{label}</MarkerContent>
        <MarkerIcon>
          {open ? (
            <ChevronDown size={14} className={CARET_CLASS} />
          ) : (
            <ChevronRight size={14} className={CARET_CLASS} />
          )}
        </MarkerIcon>
      </CollapsibleTrigger>
      <CollapsibleContent className={`turn-summary-panel ${TOOL_DISCLOSURE_PANEL_CLASS}`}>
        <div className="turn-summary-body flex flex-col gap-3 pt-3">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * "Working for 12s" at the top of a turn still running, drawn as the summary it becomes: when the turn ends the same
 * line reads "Worked for 38s" and the steps under it fold, so nothing above the answer moves. It is a plain timer: the
 * working line at the end of the turn is the one that shimmers, and two moving lines would compete.
 */
export function TurnRunning({ label }: { label: string }) {
  useLanguage()
  return (
    <div className="turn-summary flex flex-col" role="status">
      <Marker
        className="w-fit max-w-full"
        render={<SummaryDisclosureButton tabIndex={-1} className="pointer-events-none" />}
      >
        <MarkerContent className="flex-none text-muted-foreground tabular-nums">{label}</MarkerContent>
      </Marker>
    </div>
  )
}
