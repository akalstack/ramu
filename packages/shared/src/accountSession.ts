// How a device keeps and renews the token of its Ramu account sign-in; the host and the phone both use this. The
// account ends a token a year after it was made, so a device makes a new one every month. The new one is saved beside the
// current one before anything is sent, and from then on it is always tried first: once the account has seen it, any later
// use of the old one looks like a copied token and ends the sign-in for both. The old one is used again only right after
// the account said it does not know the new one. The rules are the account service's own ("How long a sign-in lasts").

export const SESSION_RENEWAL = {
  /** How old a token gets before the device makes the next one. */
  everyMs: 30 * 24 * 60 * 60_000,
  /** How often a device looks whether that is due, and the wait after an account that cannot renew. */
  checkMs: 24 * 60 * 60_000,
  /** The wait after a renewal that got no usable answer. */
  retryMs: 60 * 60_000,
  /**
   * How long the current token is used after the account said it does not know the new one, before that is asked again.
   * Well under the ten minutes it has once the new one is used: an earlier question can reach the account late, and
   * count as that use.
   */
  trustMs: 5 * 60_000,
  /** How long one request of a renewal may take. */
  requestMs: 20_000,
} as const

export interface SavedSession {
  token: string
  /** When the token was taken; absent for one saved by a version that did not renew. */
  savedAt?: number
  /** The token to replace it, saved before the account hears of it. */
  next?: string
}

/** What the device provides: its protected storage, its connection to the account, and random bytes. */
export interface SessionDevice {
  read(): Promise<SavedSession | null>
  /** Replaces the kept sign-in and resolves only once it is safely stored. */
  write(session: SavedSession): Promise<void>
  /**
   * Forgets the kept sign-in, which is over, and says so to the person. `byCopy`: another copy of it, such as on a
   * restored or cloned device, had renewed it.
   */
  ended(byCopy: boolean): Promise<void>
  /** One request to the account with this token, given up after `SESSION_RENEWAL.requestMs`. */
  send(method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<Response>
  /** Cryptographically secure random bytes, or null when this device has none. */
  random(bytes: number): Promise<Uint8Array | null>
  /** Something to look into; never holds a token. */
  warn(message: string): void
}

/** Which of two saved tokens is known to be the one to use; the current one only until `until`. */
type Known = { next: string; use: 'next' } | { next: string; use: 'token'; until: number }

/** Whether a wait of at most `span` still runs. One set under a clock that was ahead is over, not years long. */
const waiting = (until: number, span: number) => until > Date.now() && until <= Date.now() + span

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

export class AccountSession {
  private known: Known | null = null
  private renewing: Promise<void> | null = null
  private restUntil = 0
  /** Until when a refused request no longer cuts the rest short. */
  private hurriedUntil = 0
  private changing: Promise<unknown> = Promise.resolve()

  constructor(private readonly device: SessionDevice) {}

  /**
   * Runs a change to the kept sign-in after the ones before it, so a late answer never undoes a newer sign-in or
   * sign-out. Every write goes through here.
   */
  change<T>(run: () => Promise<T>): Promise<T> {
    const next = this.changing.then(run, run)
    this.changing = next.catch(() => {})
    return next
  }

  /** The token to send now, or null when signed out. Throws while it is not known which of two saved ones that is. */
  async token(): Promise<string | null> {
    if (this.renewing) await this.renewing
    let saved = await this.device.read()
    if (saved && !this.usable(saved)) {
      await this.renew()
      saved = await this.device.read()
    }
    if (!saved) return null
    const token = this.usable(saved)
    if (!token) throw new Error('The Ramu account cannot be reached. Try again in a moment.')
    return token
  }

  /** Renews the token when that is due, and finishes a renewal that was interrupted. One runs at a time. */
  renew(): Promise<void> {
    this.renewing ??= this.run()
      .catch(() => {
        // The storage could not be read or written. Nothing was sent that is not saved.
        this.restUntil = Date.now() + SESSION_RENEWAL.retryMs
        this.device.warn('The Ramu account sign-in could not be renewed: this device’s credential storage failed.')
      })
      .finally(() => {
        this.renewing = null
      })
    return this.renewing
  }

  /**
   * After a 401 for `token`: another token to try the request with, or whether the account ended the sign-in. One 401
   * can be a fault of one route, so nothing is forgotten before the account says it again.
   */
  async refused(token: string): Promise<{ token?: string; ended: boolean }> {
    if (this.renewing) await this.renewing
    let saved = await this.device.read()
    if (saved?.next && [null, token].includes(this.usable(saved))) {
      // Which of the two holds is asked now, the new one first. A renewal is asked for too, since only that can tell
      // the end, but not for each refusal of a route at fault.
      this.known = null
      if (!waiting(this.hurriedUntil, SESSION_RENEWAL.retryMs)) {
        this.hurriedUntil = Date.now() + SESSION_RENEWAL.retryMs
        this.restUntil = 0
      }
      await this.renew()
      const left = await this.device.read()
      if (!left) return { ended: true }
      saved = left
    }
    const current = saved && this.usable(saved)
    if (current && current !== token) return { token: current, ended: false }
    if (!saved || saved.next || (await this.ask(token)) !== 'refused') return { ended: false }
    // Of several requests refused at once, the first ends it here.
    return { ended: (await this.end(saved)) || !(await this.device.read()) }
  }

  /** The token to sign out with at the account, of a sign-in already forgotten here; null when that cannot be told. */
  async lastToken(saved: SavedSession): Promise<string | null> {
    const known = this.usable(saved)
    if (known || !saved.next) return known
    const answer = await this.ask(saved.next)
    return answer === 'taken' ? saved.next : answer === 'refused' ? saved.token : null
  }

  private usable(saved: SavedSession): string | null {
    if (!saved.next) return saved.token
    if (this.known?.next !== saved.next) return null
    if (this.known.use === 'next') return saved.next
    return waiting(this.known.until, SESSION_RENEWAL.trustMs) ? saved.token : null
  }

  /** Notes that the account does not know `next`, so the current token is the one to use for now. */
  private trustCurrent(next: string) {
    this.known = { next, use: 'token', until: Date.now() + SESSION_RENEWAL.trustMs }
  }

  private resting() {
    return waiting(this.restUntil, SESSION_RENEWAL.checkMs)
  }

  /** Whether the account takes this token. Only its own answer about who is signed in counts, for or against. */
  private async ask(token: string): Promise<'taken' | 'refused' | 'unknown'> {
    try {
      const response = await this.device.send('GET', '/api/me', token)
      if (response.status === 401) return 'refused'
      const user = response.ok ? ((await response.json()) as { id?: unknown } | null) : null
      return typeof user?.id === 'string' ? 'taken' : 'unknown'
    } catch {
      return 'unknown'
    }
  }

  /** Writes only over the sign-in it was decided for. */
  private put(from: SavedSession, to: SavedSession): Promise<boolean> {
    return this.change(async () => {
      if (!(await this.still(from))) return false
      await this.device.write(to)
      return true
    })
  }

  private end(from: SavedSession, byCopy = false): Promise<boolean> {
    return this.change(async () => {
      if (!(await this.still(from))) return false
      await this.device.ended(byCopy)
      return true
    })
  }

  private async still(from: SavedSession): Promise<boolean> {
    const saved = await this.device.read()
    return saved?.token === from.token && saved.next === from.next
  }

  private async run(): Promise<void> {
    let saved = await this.device.read()
    if (!saved) return
    if (saved.next) {
      if (this.known?.next === saved.next && this.known.use === 'next') return this.take(saved, saved.next)
      if (this.usable(saved)) return
      // From here the account may have seen the new token, whatever arrives back.
      this.known = null
      const answer = await this.ask(saved.next)
      if (answer === 'taken') return this.take(saved, saved.next)
      if (answer === 'unknown') return
      if (this.resting()) return this.trustCurrent(saved.next)
    } else {
      const age = Date.now() - (saved.savedAt ?? 0)
      // A token from the future was saved under a wrong clock, so its age is unknown.
      if ((age >= 0 && age < SESSION_RENEWAL.everyMs) || this.resting()) return
      const bytes = await this.device.random(32)
      if (!bytes) return
      const made = { ...saved, next: hex(bytes) }
      if (!(await this.put(saved, made))) return
      saved = made
    }
    await this.offer(saved, saved.next!)
  }

  /** Asks the account to take `next`, which it does not know yet, so the current token is still the right one to use. */
  private async offer(saved: SavedSession, next: string): Promise<void> {
    const status = await this.device.send('POST', '/api/session/renew', saved.token, { token: next }).then(
      (response) => response.status,
      () => null,
    )
    if (status === 400 || status === 403 || status === 404) {
      // 404 is an account service that cannot renew yet; the others would refuse the same token again.
      if (status !== 404) this.device.warn(`The Ramu account refused to renew this sign-in (${status}).`)
      this.restUntil = Date.now() + SESSION_RENEWAL.checkMs
      this.trustCurrent(next)
      await this.put(saved, { token: saved.token, ...(saved.savedAt ? { savedAt: saved.savedAt } : {}) })
      return
    }
    const replaced = status === 401 || status === 409
    if (!replaced) this.restUntil = Date.now() + SESSION_RENEWAL.retryMs
    // Whatever became of the renewal, the account says which token it knows before either is used again.
    const answer = await this.ask(next)
    if (answer === 'taken') return this.take(saved, next)
    if (answer === 'unknown') return
    // Both refused: the sign-in is over. Neither one alone says so.
    if (!replaced) return this.trustCurrent(next)
    const byCopy = status === 409
    // The one use of a replaced token on purpose. A 409 with a new token the account never took means that another copy
    // of this sign-in renewed it. Everywhere else the old token is kept back so as not to end a sign-in that is good;
    // this one is already over here, and only the copy still has it, so ending it for the copy too is what is wanted.
    // Sent once: past the old token's ten minutes, sending it ends the sign-in whatever the request was.
    if ((await this.end(saved, byCopy)) && byCopy)
      void this.device.send('POST', '/api/auth/sign-out', saved.token, {}).catch(() => {})
  }

  /** The account took `next`: it is the token now, even if storing that fails, which the next check does again. */
  private async take(saved: SavedSession, next: string): Promise<void> {
    this.known = { next, use: 'next' }
    await this.put(saved, { token: next, savedAt: Date.now() })
  }
}
