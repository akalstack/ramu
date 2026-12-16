/**
 * What to say under "this host is not reachable" about choosing another, given whether each other linked host answers:
 * a catalog key, or null when one does and choosing it is the next step.
 */
export function noOtherHostNote(others: readonly boolean[]): string | null {
  if (others.some(Boolean)) return null
  return others.length ? 'No other linked host is reachable right now.' : 'No other host is linked.'
}
