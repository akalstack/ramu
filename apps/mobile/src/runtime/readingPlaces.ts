/** Where a reader above the end of a conversation was: the row at the top of the screen, and how far into it. */
export interface ReadingPlace {
  row: string
  into: number
  /** How many of its turns were shown, which must be again for that row to be there. */
  turns: number
}

const KEPT = 50
const places = new Map<string, ReadingPlace>()

/** The places left while going from one thread of a project to another; one read at its end has none. */
export const readingPlaces = {
  leave(id: string, place: ReadingPlace | null): void {
    places.delete(id)
    if (place) places.set(id, place)
    if (places.size > KEPT) places.delete(places.keys().next().value!)
  },
  take(id: string): ReadingPlace | null {
    const place = places.get(id) ?? null
    places.delete(id)
    return place
  },
}
