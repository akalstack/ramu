import { translate, type Language } from '../i18n'
import { accountUsageLine, limitResetText, type LoginUsage } from './loginUsage'

/** Another login a chat at its limit can go on with, as its menu lists it. */
export interface OtherLogin {
  id: string
  /** Whether its room is known, it is at its own limit, or it has to be signed in first. */
  state: 'room' | 'unknown' | 'signed-out' | 'limited'
  /** How much room it has, in words. */
  line: string
}

const PLACE: OtherLogin['state'][] = ['room', 'unknown', 'signed-out', 'limited']

/**
 * The provider's other logins, those at their limit last. It reads only what is held already, so opening the menu never
 * waits for a provider, and it recommends none: Ramu goes to another subscription login only when the person picks it.
 */
export function otherLogins(
  order: readonly string[],
  current: string,
  usageOf: (id: string) => LoginUsage | null,
  signedOut: (id: string) => boolean,
  language: Language,
  now = Date.now(),
): OtherLogin[] {
  return order
    .filter((id) => id !== current)
    .map((id): OtherLogin => {
      if (signedOut(id)) return { id, state: 'signed-out', line: translate(language, 'Signed out') }
      const usage = usageOf(id)
      if (!usage) return { id, state: 'unknown', line: translate(language, 'Room not known') }
      if (!usage.limited) return { id, state: 'room', line: accountUsageLine(usage, language, now)! }
      const until = limitResetText(usage.reading, language, now)
      return {
        id,
        state: 'limited',
        line: until ? translate(language, 'At its limit until {0}', { 0: until }) : translate(language, 'At its limit'),
      }
    })
    .sort((a, b) => PLACE.indexOf(a.state) - PLACE.indexOf(b.state))
}
