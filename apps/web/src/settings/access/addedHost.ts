import type { Computer } from '@ramu/shared/types'

/**
 * The host an Add a host just added: the one that was not listed before. Adding one that is saved already updates it in
 * place, so then it is the one reached at `target`, the SSH name or address that was entered.
 */
export function addedHost(
  before: readonly Computer[],
  after: readonly Computer[],
  target: string,
): Computer | undefined {
  const known = new Set(before.map((computer) => computer.id))
  return (
    after.find((computer) => !known.has(computer.id)) ??
    after.find((computer) => !computer.local && (computer.ssh === target || computer.url === target))
  )
}
