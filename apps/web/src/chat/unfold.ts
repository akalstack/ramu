import { createContext } from 'react'

/** The event a folded message listens for to open itself, so text found or quoted inside it is not left hidden. */
export const UNFOLD_EVENT = 'ramu-unfold'

/**
 * What Find in conversation looks for, lowercased and trimmed; empty while it is closed or has no words. A closed fold
 * that holds them keeps its part in the page, hidden until found, so Find counts what is inside and can open it.
 * `atOnce` is for a link about to scroll to a message inside one, which cannot wait for the others to be drawn.
 */
export const FindingText = createContext({ needle: '', atOnce: false })

/** How much of a fold's data is looked through before it is kept in the page anyway. */
const MAX_VALUES = 5000
const MAX_DEPTH = 8

/**
 * Whether the data a fold shows holds `needle` (lowercase) in any of its words. Only a fold that does is drawn hidden
 * for Find, so a long thread does not draw every tool's output to look for a word. A fold too large to look through
 * says yes: Find then searches what it draws.
 */
export function foldHolds(value: unknown, needle: string): boolean {
  if (!needle) return false
  let left = MAX_VALUES
  const walk = (item: unknown, depth: number): boolean => {
    if (--left < 0) return true
    if (typeof item === 'string') return item.toLowerCase().includes(needle)
    if (typeof item === 'number') return String(item).includes(needle)
    if (!item || typeof item !== 'object' || depth > MAX_DEPTH) return false
    const values = item instanceof Map ? [...item.values()] : Array.isArray(item) ? item : Object.values(item)
    return values.some((child) => walk(child, depth + 1))
  }
  return walk(value, 0)
}

/**
 * Opens every fold around `element`, outermost first: a long message folded to its first lines, and a disclosure's
 * part kept hidden for Find (`hidden="until-found"`), which opens on `beforematch` as it would for the browser's own
 * find. Returns whether there was any to open.
 */
export function unfoldAround(element: Element | null | undefined): boolean {
  const folds: Element[] = []
  for (let node = element ?? null; node; node = node.parentElement)
    if (node.getAttribute('data-folded') === 'true' || node.hasAttribute('hidden')) folds.unshift(node)
  for (const fold of folds) fold.dispatchEvent(new Event(fold.hasAttribute('hidden') ? 'beforematch' : UNFOLD_EVENT))
  return folds.length > 0
}
