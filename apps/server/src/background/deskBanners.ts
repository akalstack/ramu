import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { PushEvents } from '@ramu/shared/api'
import { BANNER_STATES } from '@ramu/shared/chat/noticeRouting'

/** A desktop that has not said by then whether it showed the banner counts as not having shown it. */
export const ASK_MS = 5_000
/** Notices asked about at once; any more go to the phone unasked. */
const MAX_ASKED = 100
/** Far more than wait at a time; what rests on the oldest goes out. */
const MAX_TOKENS = 1_000

const answerSchema = z.object({
  tokens: z
    .array(z.string().regex(/^[a-f0-9]{32}$/))
    .min(1)
    .max(MAX_ASKED),
  state: z.enum(BANNER_STATES),
})

/** Told which of the notices some desktop showed to a person at that computer. */
type Told = (shown: ReadonlySet<string>) => void

interface Asked {
  open: Set<string>
  shown: Map<string, string>
  finish: () => void
}

interface Token<Connection> {
  connection: Connection
  id: string
  asked: Asked
}

/**
 * Asks the connected desktops whether they showed the banner for a notice to someone who is at that computer. Each
 * question carries a random token made for one connection, so a device can answer only for a notice this host asked it
 * about, on the connection it was asked on. Once one has said so, it answers for the notice alone: when its connection
 * closes or it says nobody is there any more, the notice is `left`.
 */
export class DeskBanners<Connection extends object> {
  /** Desktops that answer, and the device each belongs to. One whose connection is lost is not asked. */
  private readonly desktops = new Map<Connection, string>()
  private readonly tokens = new Map<string, Token<Connection>>()

  constructor(
    private readonly host: {
      /** Sends the question; false when the connection cannot take it. */
      send(connection: Connection, payload: PushEvents['notices:ask']): boolean
      left(ids: string[]): void
      opened(ids: string[]): void
    },
  ) {}

  connect(connection: Connection, owner: string): void {
    this.desktops.set(connection, owner)
  }

  /** The connection closed, even if it may come back: whether the person still sees the banner is not known. */
  disconnect(connection: Connection): void {
    this.desktops.delete(connection)
    this.gone([...this.tokens].filter(([, token]) => token.connection === connection).map(([key]) => key))
  }

  /** Whether any desktop was asked; `told` is then called once, within `ASK_MS`. */
  ask(notices: readonly string[], told: Told): boolean {
    const ids = [...new Set(notices)].slice(0, MAX_ASKED)
    const asked: Asked = { open: new Set(), shown: new Map(), finish: () => {} }
    for (const connection of [...this.desktops.keys()]) {
      const asks = ids.map((id) => ({ id, token: randomBytes(16).toString('hex') }))
      if (!this.host.send(connection, { asks })) continue
      for (const { id, token } of asks) {
        this.tokens.set(token, { connection, id, asked })
        asked.open.add(token)
      }
    }
    if (!asked.open.size) return false
    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      for (const token of asked.open) this.tokens.delete(token)
      asked.open.clear()
      told(new Set(asked.shown.keys()))
    }
    const timer = setTimeout(finish, ASK_MS)
    timer.unref?.()
    asked.finish = finish
    while (this.tokens.size > MAX_TOKENS) this.gone([this.tokens.keys().next().value!])
    return true
  }

  /** What a device says of its banners; a token that is not one of its own, or no longer waited on, changes nothing. */
  answer(owner: string, input: unknown): void {
    const { tokens, state } = answerSchema.parse(input)
    const own = tokens.filter((key) => {
      const token = this.tokens.get(key)
      return !!token && this.desktops.get(token.connection) === owner
    })
    if (state === 'shown') for (const key of own) this.shown(key)
    else if (state === 'opened') {
      // First, so one opened before the others were answered for is not taken for one nobody showed.
      if (own.length) this.host.opened(own.map((key) => this.tokens.get(key)!.id))
      this.drop(own)
    } else this.gone(own)
  }

  private shown(key: string) {
    const { id, asked } = this.tokens.get(key)!
    if (!asked.open.delete(key)) return
    // The first desktop to say so answers for the notice.
    if (asked.shown.has(id)) this.tokens.delete(key)
    else asked.shown.set(id, key)
    this.settle(asked)
  }

  private gone(keys: string[]) {
    const left = this.drop(keys)
    if (left.length) this.host.left(left)
  }

  /** Forgets these tokens, and returns the notices whose wait rested on one of them. */
  private drop(keys: string[]): string[] {
    const waiting: string[] = []
    const asked = new Set<Asked>()
    for (const key of keys) {
      const token = this.tokens.get(key)
      if (!token) continue
      this.tokens.delete(key)
      asked.add(token.asked)
      token.asked.open.delete(key)
      if (token.asked.shown.get(token.id) !== key) continue
      token.asked.shown.delete(token.id)
      waiting.push(token.id)
    }
    // Still being asked about others: the answer leaves this one out. Already answered: its wait ends.
    for (const each of asked) this.settle(each)
    return waiting
  }

  /** The answer is complete once every notice was shown somewhere or every desktop has spoken. */
  private settle(asked: Asked) {
    const undecided = [...asked.open].some((key) => !asked.shown.has(this.tokens.get(key)!.id))
    if (!undecided) asked.finish()
  }
}
