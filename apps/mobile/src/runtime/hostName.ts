import { followHostName } from '@ramu/shared/hostLabel'
import type { Computer } from './types'

/**
 * What a saved host changes when it answers with its own name: a host not renamed on this phone takes that name. A save
 * from before the phone kept this follows the host when it still carried the placeholder or a name the host went by.
 */
export function followedName(
  saved: Pick<Computer, 'name' | 'named' | 'auto' | 'address'>,
  own: string | undefined,
): Partial<Pick<Computer, 'name' | 'named'>> {
  let copies: string[] = []
  try {
    copies = [new URL(saved.address).hostname]
  } catch {}
  const named = saved.named ?? (saved.auto ? false : undefined)
  const next = followHostName({ name: saved.name, ...(named === undefined ? {} : { named }) }, { own, copies })
  return {
    ...(next.name === saved.name ? {} : { name: next.name }),
    ...(next.named === undefined || next.named === saved.named ? {} : { named: next.named }),
  }
}
