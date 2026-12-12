import { followHostName } from '@ramu/shared/hostLabel'
import type { Computer } from './types'

/**
 * What a saved host changes when it answers with its own name: a host not renamed on this phone takes that name. A save
 * that does not say whether it was renamed follows the host when it carries a name the host went by.
 */
export function followedName(
  saved: Pick<Computer, 'name' | 'named' | 'address'>,
  own: string | undefined,
): Partial<Pick<Computer, 'name' | 'named'>> {
  let copies: string[] = []
  try {
    copies = [new URL(saved.address).hostname]
  } catch {}
  const next = followHostName(
    { name: saved.name, ...(saved.named === undefined ? {} : { named: saved.named }) },
    { own, copies },
  )
  return {
    ...(next.name === saved.name ? {} : { name: next.name }),
    ...(next.named === undefined || next.named === saved.named ? {} : { named: next.named }),
  }
}

/**
 * A saved host as the phone keeps it. A 1.x save marked a host still carrying its placeholder name with `auto`; that
 * becomes not renamed here, once, when the profile loads.
 */
export function savedHost<T extends Computer>(saved: T & { auto?: boolean }): T {
  const { auto, ...host } = saved
  return {
    ...host,
    ...(auto && host.named === undefined ? { named: false } : {}),
  } as T
}
