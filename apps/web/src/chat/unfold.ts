import { createContext } from 'react'
import type { AgentEvent } from '@ramu/shared/types'

/** The event a folded message listens for to open itself, so text found or quoted inside it is not left hidden. */
export const UNFOLD_EVENT = 'ramu-unfold'

/**
 * The words a link or a quote is about to scroll to, lowercased and trimmed; empty otherwise. A closed fold that holds
 * them keeps its part in the page, hidden until found, so it can be opened and scrolled to.
 */
export const FindingText = createContext('')

/**
 * The event whose row holds Find's current match; null while there is none. The folds around it keep their part in the
 * page, hidden until found, so the match can be shown. No other fold is drawn for Find: it counts from the
 * conversation's data.
 */
export const FoundEvent = createContext<AgentEvent | null>(null)
/** Set inside the row of that event. */
export const InFoundRow = createContext(false)

/** Whether `value`, the events or blocks a fold shows, includes `event` itself. */
export function includesEvent(value: unknown, event: AgentEvent, depth = 0): boolean {
  if (value === event) return true
  if (!value || typeof value !== 'object' || depth > 4) return false
  if (Array.isArray(value)) return value.some((item) => includesEvent(item, event, depth + 1))
  const block = value as { event?: unknown; tools?: unknown }
  return 'event' in block || 'tools' in block ? includesEvent(block.event ?? block.tools, event, depth + 1) : false
}

/** How much of a fold's data is looked through before it is kept in the page anyway. */
const MAX_VALUES = 5000
const MAX_DEPTH = 8

/**
 * Whether the data a fold shows holds `needle` (lowercase) in any of its words. Only a fold that does is drawn hidden
 * for a link, so a long thread does not draw every tool's output to look for a message. A fold too large to look
 * through says yes: what it draws is then searched.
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
