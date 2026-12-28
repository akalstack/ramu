import { useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { CollapsibleContent } from '@/components/ui/collapsible'
import { FindingText, foldHolds, FoundEvent, includesEvent, InFoundRow } from './unfold'

const valueOf = (value: unknown) => (typeof value === 'function' ? (value as () => unknown)() : value)

/**
 * The part a transcript disclosure opens to, drawn only while it is open. A closed one is also kept in the page, hidden
 * until found, while something in it is about to be shown: what a link or a quote leads to (`holds`, the data it
 * shows; left out, whatever it draws), or the current match of Find in conversation. That is in the row of the
 * match's event, or in a fold around that row, which names what it folds in `events`. `quiet` keeps it out of Find:
 * what a call was given and printed is searched only once the person opens it. `holds` and `events` can be functions,
 * so they are gathered only while they are looked through.
 */
export function FoldPanel({
  holds,
  events,
  quiet = false,
  ...props
}: ComponentProps<typeof CollapsibleContent> & { holds?: unknown; events?: unknown; quiet?: boolean }) {
  const needle = useContext(FindingText)
  const found = useContext(FoundEvent)
  const inRow = useContext(InFoundRow)
  const linked = useMemo(
    () => needle !== '' && (holds === undefined || foldHolds(valueOf(holds), needle)),
    [holds, needle],
  )
  const hidden =
    linked || (!!found && !quiet && (inRow || (events !== undefined && includesEvent(valueOf(events), found))))
  // The panel starts to listen for a match being shown when it mounts, and one that mounted closed had nothing in the
  // page to listen on, so Find could not open it. One with nothing in the page mounts afresh as Find draws it; one that
  // is open keeps its place and what is open inside it.
  const panel = useRef<HTMLDivElement>(null)
  const [mount, setMount] = useState(0)
  const [ready, setReady] = useState(false)
  useLayoutEffect(() => {
    if (hidden && !panel.current) setMount((count) => count + 1)
    setReady(hidden)
  }, [hidden])
  return <CollapsibleContent key={mount} ref={panel} {...props} hiddenUntilFound={hidden && ready} />
}
