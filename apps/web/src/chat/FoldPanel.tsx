import { useContext, useEffect, useMemo, useState, type ComponentProps } from 'react'
import { CollapsibleContent } from '@/components/ui/collapsible'
import { inTurn } from '../lib/inTurn'
import { FindingText, foldHolds } from './unfold'

/**
 * The part a transcript disclosure opens to. While Find in conversation looks for words this part holds (`holds`, the
 * data it shows; left out, whatever it draws), a closed one stays in the page hidden until found, so Find counts the
 * matches inside it and opens it to show one. Otherwise a closed one is not drawn. A function for `holds` gathers that
 * data only while Find looks.
 */
export function FoldPanel({ holds, ...props }: ComponentProps<typeof CollapsibleContent> & { holds?: unknown }) {
  const { needle, atOnce } = useContext(FindingText)
  const searched = useMemo(
    () => needle !== '' && (holds === undefined || foldHolds(typeof holds === 'function' ? holds() : holds, needle)),
    [holds, needle],
  )
  const [drawn, setDrawn] = useState(false)
  // The first letter typed is in nearly every fold of a long thread, and drawing them all at once held the window up.
  useEffect(() => {
    if (!searched || atOnce) return
    const leave = inTurn(() => setDrawn(true))
    return () => {
      leave()
      setDrawn(false)
    }
  }, [searched, atOnce])
  return <CollapsibleContent {...props} hiddenUntilFound={searched && (atOnce || drawn)} />
}
