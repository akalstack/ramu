// What a browser may pair with. No React Native imports, so Node tests cover it.
import type { PairInput } from '@ramu/contracts'
import type { Computer } from './types'

/** Whether a page may open this address. One served over https cannot reach a plain http address, at home or away. */
export function browserReaches(url: string, pageProtocol: string): boolean {
  return url.startsWith('https://') || pageProtocol === 'http:'
}

/** The host a link leads to when this browser already uses it, so opening the link again just opens the host. */
export function savedHostFor(offer: PairInput, computers: readonly Computer[]): Computer | undefined {
  return computers.find(
    (computer) =>
      computer.status !== 'revoked' &&
      (computer.address === offer.url || (!!offer.key && computer.sealKey === offer.key)) &&
      // The same address with another key is another host, or one that was set up again: it has to be paired.
      (!offer.key || !computer.sealKey || computer.sealKey === offer.key),
  )
}
