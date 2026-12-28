import { createContext, useContext, useState } from 'react'

/**
 * A list beside the thing chosen in it, wherever the two may not both fit: the list then takes the whole width in place
 * of the detail, and picking brings the detail back at full width. `useRoom` says whether they fit.
 */
export interface ListPlace {
  /** What the detail shows. */
  detail: string | undefined
  /** Whether the list stands in the detail's place while only one fits. */
  open: boolean
  /** The detail was picked from the full-width list, so Escape leads back to it. */
  picked: boolean
  /** A pick whose detail has not come yet. */
  picking: boolean
}

/** The place for a detail that has just come: a picked one keeps its way back, any other starts at the detail. */
export const placeFor = (detail: string | undefined, listFirst: boolean, last?: ListPlace): ListPlace => ({
  detail,
  open: listFirst,
  picked: !listFirst && !!last?.picking,
  picking: false,
})
export const pickedPlace = (place: ListPlace): ListPlace => ({ ...place, open: false, picked: true, picking: true })
/** Opened or closed by its button, or by something that needs it. */
export const shownPlace = (place: ListPlace, open: boolean): ListPlace =>
  place.open === open ? place : { ...place, open, picked: false, picking: false }

/** Where Escape goes from here: back to the detail, back to the list it was picked in, or nowhere of this view's own. */
export function escapePlace(place: ListPlace, listFirst: boolean): ListPlace | null {
  if (place.open) return listFirst ? null : shownPlace(place, false)
  return place.picked ? shownPlace(place, true) : null
}

/** What a page of items shows: with room for one, the item the person chose, else the list. */
export const sharedPlace = (open: boolean, fits: boolean, chosen: boolean): 'both' | 'list' | 'detail' =>
  !open ? 'list' : fits ? 'both' : chosen ? 'detail' : 'list'

/** Remembers which of the two shows while only one fits. `listFirst` is a view with nothing to show but its list. */
export function useListPlace(detail: string | undefined, listFirst: boolean) {
  const [place, setPlace] = useState(() => placeFor(detail, listFirst))
  let current = place
  if (place.detail !== detail) {
    current = placeFor(detail, listFirst, place)
    setPlace(current)
  }
  return {
    open: current.open,
    show: (open: boolean) => setPlace((now) => shownPlace(now, open)),
    pick: () => setPlace(pickedPlace),
    /** Whether Escape had somewhere to go. */
    escape: () => {
      const next = escapePlace(current, listFirst)
      if (next) setPlace(next)
      return !!next
    },
  }
}

const PickedContext = createContext<() => void>(() => {})
/** Tells the list above, from any row in it, that a row was picked: also the one already shown. */
export const ListPicked = PickedContext.Provider
export const useListPicked = () => useContext(PickedContext)

/** Whether a list in `ListDetail` is on screen, rather than behind the item that has its place. */
export const ListShown = createContext(true)
