import type { TurnTokens } from '@ramu/shared/types'

/** A running turn total with one more call added; an unreported call leaves it as it was. */
export function addTokens(total: TurnTokens | null, call: TurnTokens | null): TurnTokens | null {
  if (!call) return total
  const sum = (a?: number, b?: number) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0))
  const cacheRead = sum(total?.cacheRead, call.cacheRead)
  const cacheWrite = sum(total?.cacheWrite, call.cacheWrite)
  return {
    input: (total?.input ?? 0) + call.input,
    output: (total?.output ?? 0) + call.output,
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
  }
}
