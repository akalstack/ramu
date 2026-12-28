import type { ProblemOpening } from '@ramu/shared/problems'

/**
 * How long the latest screens took to open on this phone, kept while the app runs and sent only with a problem report.
 * The app's own code is timed, so a tap counts from the moment the app opens a screen for it.
 */
const KEPT = 40
/** An opening that never reports its end stops being timed here. */
const LIMIT_MS = 5000
const BEAT_MS = 16

const openings: ProblemOpening[] = []
let current: ProblemOpening | undefined
/** Its rows are still to come, so it is timed past the end of its slide. */
let rowsToCome = false
let beat: ReturnType<typeof setInterval> | undefined

function stop() {
  if (beat) clearInterval(beat)
  beat = undefined
  current = undefined
  rowsToCome = false
}
/** Everything there was to time has come. */
const over = () => current?.settled !== undefined && !rowsToCome

export const openingTimes = {
  /** A screen was asked for: a tap, a notification, a link. */
  asked(screen: string, now = Date.now()) {
    stop()
    const opening: ProblemOpening = { screen: screen.slice(0, 100), at: now, held: 0 }
    current = opening
    openings.push(opening)
    if (openings.length > KEPT) openings.shift()
    // The gap between two beats is how long the app's code kept everything waiting.
    let last = now
    beat = setInterval(() => {
      const at = Date.now()
      opening.held = Math.max(opening.held, at - last - BEAT_MS)
      last = at
      if (at - opening.at > LIMIT_MS || over()) stop()
    }, BEAT_MS)
  },
  /** The screen asked for last began to slide in, or stood still. */
  mark(step: 'slide' | 'settled', now = Date.now()) {
    if (current && current[step] === undefined) current[step] = now - current.at
  },
  /** A conversation is being drawn: it is timed until its rows show. */
  conversation(items: number) {
    if (!current || current.items !== undefined) return
    current.items = items
    rowsToCome = true
  },
  shown(now = Date.now()) {
    if (!current || current.shown !== undefined) return
    current.shown = now - current.at
    rowsToCome = false
  },
  list: (): readonly ProblemOpening[] => openings,
}
