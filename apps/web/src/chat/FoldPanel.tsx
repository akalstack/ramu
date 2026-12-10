import { useContext, useMemo, type ComponentProps } from 'react'
import { CollapsibleContent } from '@/components/ui/collapsible'
import { FindingText, foldHolds } from './unfold'

/**
 * The part a transcript disclosure opens to. While Find in conversation looks for words this part holds (`holds`, the
 * data it shows; left out, whatever it draws), a closed one stays in the page hidden until found, so Find counts the
 * matches inside it and opens it to show one. Otherwise a closed one is not drawn.
 */
export function FoldPanel({ holds, ...props }: ComponentProps<typeof CollapsibleContent> & { holds?: unknown }) {
  const needle = useContext(FindingText)
  const searched = useMemo(() => needle !== '' && (holds === undefined || foldHolds(holds, needle)), [holds, needle])
  return <CollapsibleContent {...props} hiddenUntilFound={searched} />
}
