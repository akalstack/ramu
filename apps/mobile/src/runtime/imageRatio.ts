/** The shape a picture's frame takes before its own is known: most screenshots and photos sit near it. */
export const PLACEHOLDER_RATIO = 4 / 3

/** Enough for every picture of a long thread; the oldest goes first. */
const KEPT = 300
const known = new Map<string, number>()

/** Inline pictures can be long data addresses; their length and ends tell them apart without keeping them whole. */
const keyOf = (source: string) =>
  source.length > 256 ? `${source.length}:${source.slice(0, 96)}:${source.slice(-96)}` : source

/**
 * The shape a picture's frame opens at: its own once this phone has measured it, so a row drawn again as the list
 * recycles it or the thread updates opens at its final size instead of growing from the placeholder each time.
 */
export function knownRatio(source: string | null | undefined): number {
  return (source && known.get(keyOf(source))) || PLACEHOLDER_RATIO
}

/** Notes a picture's measured size; returns its shape, or undefined when the size says nothing. */
export function rememberRatio(source: string, width: number, height: number): number | undefined {
  if (!(width > 0 && height > 0)) return undefined
  const ratio = width / height
  const key = keyOf(source)
  known.delete(key)
  known.set(key, ratio)
  if (known.size > KEPT) known.delete(known.keys().next().value!)
  return ratio
}
