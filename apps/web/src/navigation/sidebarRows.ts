// Which places the sidebar lists as rows above the threads; the others wait in its More menu.
import { useSyncExternalStore } from 'react'
import { deviceStorage } from '../deviceStorage'

/** Places the person can move between the rows and More. Needs you is always a row. */
export const MOVABLE_PLACES = ['pulls', 'issues', 'routines', 'artifacts', 'customize'] as const
export type MovablePlace = (typeof MOVABLE_PLACES)[number]

const DEFAULT_ROWS: readonly MovablePlace[] = ['pulls', 'artifacts', 'customize']
const KEY = 'ramu.sidebar-rows'

/** The saved choice; anything unreadable counts as the default, and places a newer Ramu saved are skipped. */
export function parseSidebarRows(raw: string | null): readonly MovablePlace[] {
  if (raw === null) return DEFAULT_ROWS
  try {
    const saved: unknown = JSON.parse(raw)
    return Array.isArray(saved) ? MOVABLE_PLACES.filter((place) => saved.includes(place)) : DEFAULT_ROWS
  } catch {
    return DEFAULT_ROWS
  }
}

/** The places shown as rows, shared by every window on this device, and a toggle for one of them. */
export function useSidebarRows(): [readonly MovablePlace[], (place: MovablePlace) => void] {
  const raw = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((key) => key === KEY && listener()),
    () => deviceStorage.getItem(KEY),
    () => deviceStorage.getItem(KEY),
  )
  const rows = parseSidebarRows(raw)
  const toggle = (place: MovablePlace) =>
    deviceStorage.setItem(
      KEY,
      JSON.stringify(rows.includes(place) ? rows.filter((row) => row !== place) : [...rows, place]),
    )
  return [rows, toggle]
}
