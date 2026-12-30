import { DESK_WAIT_MS, type BannerState } from '@ramu/shared/chat/noticeRouting'

/** How often it is checked that the person is still at the computer, while a host counts on it. */
const CHECK_MS = 10_000
/** Far more notices than a host asks about late. */
const KEPT = 500

/**
 * Tells one host what became of the banners for its notices, so the phone waits only while the person can see one here.
 * `shown` is said once the system reports the banner and only while somebody uses this computer; if they leave before the
 * host's wait is over, it hears that too. A notice this app knows nothing of is answered as missed, at once.
 */
export function createBannerAnswers(options: {
  inUse: () => boolean
  answer: (tokens: string[], state: BannerState) => void
}) {
  /** Being put together, shown, or not to be shown, by the host's id for the notice; and the host's question. */
  const notices = new Map<string, { state: 'working' | 'shown' | 'missed'; token?: string }>()
  /** What the host waits for, until when. */
  const waits = new Map<string, number>()
  let timer: ReturnType<typeof setInterval> | undefined
  const check = () => {
    const now = Date.now()
    for (const [token, until] of waits) if (until <= now) waits.delete(token)
    if (waits.size && !options.inUse()) leave()
    if (waits.size) return
    clearInterval(timer)
    timer = undefined
  }
  const leave = () => {
    if (!waits.size) return
    options.answer([...waits.keys()], 'left')
    waits.clear()
  }
  const reply = (tokens: string[], state: 'shown' | 'missed') => {
    if (!tokens.length) return
    const told = state === 'shown' && options.inUse() ? 'shown' : 'missed'
    options.answer(tokens, told)
    if (told === 'missed') return
    // A little longer than the host waits, whose clock started later.
    for (const token of tokens) waits.set(token, Date.now() + DESK_WAIT_MS + CHECK_MS)
    timer ??= setInterval(check, CHECK_MS)
    timer.unref?.()
  }
  const settle = (ids: string[], state: 'shown' | 'missed') => {
    const tokens: string[] = []
    for (const id of ids) {
      const notice = notices.get(id)
      if (notice?.state !== 'working') continue
      notice.state = state
      if (notice.token) tokens.push(notice.token)
    }
    reply(tokens, state)
  }
  return {
    /** The host's event arrived, and whether it shows here is being worked out. */
    begin(id: string) {
      notices.delete(id)
      notices.set(id, { state: 'working' })
      if (notices.size > KEPT) notices.delete(notices.keys().next().value!)
    },
    shown: (ids: string[]) => settle(ids, 'shown'),
    missed: (ids: string[]) => settle(ids, 'missed'),
    /** The person opened it from its banner. */
    opened(id: string) {
      const token = notices.get(id)?.token
      if (token && waits.delete(token)) options.answer([token], 'opened')
    },
    ask(asks: readonly { token: string; id: string }[]) {
      const known: Record<'shown' | 'missed', string[]> = { shown: [], missed: [] }
      for (const { token, id } of asks) {
        const notice = notices.get(id)
        if (notice) notice.token = token
        if (notice?.state !== 'working') known[notice?.state ?? 'missed'].push(token)
      }
      reply(known.shown, 'shown')
      reply(known.missed, 'missed')
    },
    /** Nobody is at the computer any more. */
    leave,
  }
}
