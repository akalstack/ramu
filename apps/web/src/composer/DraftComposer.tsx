import { useLayoutEffect, type ComponentProps, type RefObject } from 'react'
import { Composer } from './Composer'
import { useDraftPersistence, type DraftConsumption } from './drafts'
import { useDraftText, type DraftState } from './draftState'

/** The text as last drawn, with the function that clears exactly that text from storage once it has gone out. */
export interface DrawnDraft {
  text: string
  consume: () => DraftConsumption
}

/** The message box over a draft held in `draft`: only this box redraws as the person types. */
export function DraftComposer({
  draft,
  ...props
}: Omit<ComponentProps<typeof Composer>, 'value' | 'onChange'> & { draft: DraftState }) {
  return <Composer {...props} value={useDraftText(draft)} onChange={draft.set} />
}

/**
 * Saves `draft` under `storageKey` as it changes, drawing nothing, so saving does not redraw the view that holds it.
 * Also mounted while the box itself is hidden (an archived thread), so the text is kept either way.
 */
export function DraftPersistence({
  draft,
  storageKey,
  host,
  drawn,
}: {
  draft: DraftState
  storageKey: string
  host: string
  drawn: RefObject<DrawnDraft | null>
}) {
  const text = useDraftText(draft)
  const consume = useDraftPersistence(storageKey, text, host)
  useLayoutEffect(() => {
    drawn.current = { text, consume }
  })
  return null
}
