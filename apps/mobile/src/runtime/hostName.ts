import { followHostName } from '@ramu/shared/hostLabel'
import { sendsTokenInClear } from '@ramu/shared/networkLabel'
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
 * becomes not renamed here, once, when the profile loads. A save from before pairing recorded whether the token was
 * issued over plain http records it from the address the host uses, so it holds wherever the host moves next.
 */
export function savedHost<T extends Computer>(saved: T & { auto?: boolean }): T {
  const { auto, ...host } = saved
  return {
    ...host,
    ...(auto && host.named === undefined ? { named: false } : {}),
    ...(host.plainLan === undefined && typeof host.address === 'string'
      ? { plainLan: sendsTokenInClear(host.address) }
      : {}),
  } as T
}
