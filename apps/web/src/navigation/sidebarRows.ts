// Which places the sidebar lists as rows above the threads, and in what order; the others wait in its More menu.
import { useSyncExternalStore } from 'react'
import { deviceStorage } from '../deviceStorage'

/** Places the person can move between the rows and More, in their default order. Needs you is always a row. */
export const MOVABLE_PLACES = ['pulls', 'issues', 'routines', 'artifacts', 'customize'] as const
export type MovablePlace = (typeof MOVABLE_PLACES)[number]

const DEFAULT_ROWS: readonly MovablePlace[] = ['pulls', 'issues', 'customize']
/** The default before Issues replaced Artifacts. Turning a row off and on again saved it as if chosen. */
const PREVIOUS_DEFAULT_ROWS: readonly MovablePlace[] = ['pulls', 'artifacts', 'customize']
/** The places shown, as an array. Older builds saved only this; it is still the whole truth about what is shown. */
const KEY = 'ramu.sidebar-rows'
/** The person's order of every movable place, shown or not, so a hidden one returns where it was. */
const ORDER_KEY = 'ramu.sidebar-order'

/** The places the person chose to show; anything unreadable counts as the default, and unknown places are skipped. */
function parseShown(raw: string | null): ReadonlySet<MovablePlace> {
  if (raw === null) return new Set(DEFAULT_ROWS)
  try {
    const saved: unknown = JSON.parse(raw)
    return Array.isArray(saved)
      ? new Set(MOVABLE_PLACES.filter((place) => saved.includes(place)))
      : new Set(DEFAULT_ROWS)
  } catch {
    return new Set(DEFAULT_ROWS)
  }
}

/** The saved order of every movable place: unknown places are skipped, and places it lacks follow in default order. */
export function parseSidebarOrder(raw: string | null): readonly MovablePlace[] {
  let saved: unknown = null
  try {
    saved = raw === null ? null : JSON.parse(raw)
  } catch {
    saved = null
  }
  const known = Array.isArray(saved)
    ? saved.filter((place, at): place is MovablePlace => MOVABLE_PLACES.includes(place) && saved.indexOf(place) === at)
    : []
  return [...known, ...MOVABLE_PLACES.filter((place) => !known.includes(place))]
}

/** The places shown as rows, in the person's order; with no saved order this is the default order, as before. */
export function parseSidebarRows(raw: string | null, order: string | null = null): readonly MovablePlace[] {
  const shown = parseShown(raw)
  const sorted = parseSidebarOrder(order)
  const isPreviousDefault =
    shown.size === PREVIOUS_DEFAULT_ROWS.length &&
    PREVIOUS_DEFAULT_ROWS.every((place) => shown.has(place)) &&
    sorted.every((place, at) => place === MOVABLE_PLACES[at])
  return sorted.filter((place) => (isPreviousDefault ? DEFAULT_ROWS.includes(place) : shown.has(place)))
}

/** `list` with `from` placed where `to` is. */
export function moveInOrder<T>(list: readonly T[], from: T, to: T): T[] {
  const next = list.filter((item) => item !== from)
  const at = list.indexOf(to)
  if (!list.includes(from) || at < 0) return [...list]
  next.splice(at, 0, from)
  return next
}

export interface SidebarLayout {
  /** The places shown as rows, in order. */
  rows: readonly MovablePlace[]
  /** Every movable place in the person's order, shown or not. */
  order: readonly MovablePlace[]
  toggle: (place: MovablePlace) => void
  /** Puts `from` where `to` is. */
  move: (from: MovablePlace, to: MovablePlace) => void
}

/** The sidebar's layout, shared by every window on this device. */
export function useSidebarLayout(): SidebarLayout {
  const subscribe = (listener: () => void) =>
    deviceStorage.subscribe((key) => (key === KEY || key === ORDER_KEY) && listener())
  const raw = useSyncExternalStore(
    subscribe,
    () => deviceStorage.getItem(KEY),
    () => deviceStorage.getItem(KEY),
  )
  const rawOrder = useSyncExternalStore(
    subscribe,
    () => deviceStorage.getItem(ORDER_KEY),
    () => deviceStorage.getItem(ORDER_KEY),
  )
  const order = parseSidebarOrder(rawOrder)
  const rows = parseSidebarRows(raw, rawOrder)
  return {
    rows,
    order,
    toggle: (place) =>
      deviceStorage.setItem(
        KEY,
        JSON.stringify(rows.includes(place) ? rows.filter((row) => row !== place) : [...rows, place]),
      ),
    move: (from, to) => deviceStorage.setItem(ORDER_KEY, JSON.stringify(moveInOrder(order, from, to))),
  }
}
