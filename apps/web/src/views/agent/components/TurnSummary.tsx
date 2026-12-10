import { SummaryDisclosureButton } from '@/components/summary-disclosure-button'
import { useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/marker'
import { ChevronDown, ChevronRight } from '@/icons'
import { useKeptOpen, useRememberedOpen } from '../lib/openRows'
import { CARET_CLASS, TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'

const NOTHING: readonly string[] = []

/** "Changed 4 files · 35s": the run's steps fold into one line naming what it came to; the answer stays visible. */
export function TurnSummary({
  label,
  memoryKey,
  inside = NOTHING,
  children,
}: {
  label: string
  /** Names it for the conversation, so it stays open or shut as the reader left it when its row is drawn again. */
  memoryKey?: string
  /** The disclosures of its steps: one the person opened keeps the steps in view when the turn ends. */
  inside?: readonly string[]
  children: React.ReactNode
  sourceIndex?: number
}) {
  useLanguage()
  const [chosen, setOpen] = useRememberedOpen(memoryKey)
  const open = useKeptOpen(memoryKey, inside) || chosen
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
      <FoldPanel className={`turn-summary-panel ${TOOL_DISCLOSURE_PANEL_CLASS}`}>
        <div className="turn-summary-body flex flex-col gap-3 pt-3">{children}</div>
      </FoldPanel>
    </Collapsible>
  )
}

/**
 * "Editing 3 files · 12s" at the top of a turn still running, drawn as the summary it becomes: when the turn ends the
 * same line names what it came to ("Changed 3 files · 38s") and the steps under it fold, so nothing above the answer
 * moves. It does not shimmer: the working line at the end of the turn does, and two moving lines would compete.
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
