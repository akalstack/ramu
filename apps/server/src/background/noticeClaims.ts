import { z } from 'zod'

const STATE_KEY = 'notice-claims'
/** Far more events than arrive between two looks by another host. */
const REMEMBERED = 500
/** A linked host that does not answer this soon is treated as not having seen the event. */
const ANSWER_MS = 3_000

const claimSchema = z.object({
  id: z.string().min(1).max(500),
  hostId: z.string().min(1).max(100),
  at: z.number().int().min(0),
})
type Claim = z.infer<typeof claimSchema>
/** A sighting as a host keeps it; `settled` once this host's own claim was granted by every host it reached. */
type Kept = Claim & { settled?: boolean }
const answerSchema = z.object({ first: z.boolean() })

/** The linked hosts this host can call; `AgentHostService` in the server. */
export interface NoticeClaimLinks {
  list(): { id: string }[]
  invoke(id: string, method: string, args: unknown[]): Promise<unknown>
}

export interface NoticeClaimsHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
}

/** Whether `a` saw the event before `b`: the earlier time, and on a tie the smaller host id, so every host agrees. */
const before = (a: Claim, b: Claim) => a.at < b.at || (a.at === b.at && a.hostId < b.hostId)

/**
 * One notice per event across the person's linked hosts. An event's id is the same on every host that sees it (a
 * failing check is `check:<pull request>:<commit>` everywhere), so before telling the person a host asks each linked
 * host whether it saw the event first. Each host grants the first sighting it hears of and refuses later ones; two hosts
 * asking each other at once both give way to the earlier sighting. A host that cannot be reached counts as not having
 * seen it, and what each host learned is kept through a restart.
 */
export class NoticeClaims {
  constructor(
    private readonly host: NoticeClaimsHost,
    private readonly links: NoticeClaimLinks,
    private readonly hostId: string,
    private readonly now: () => number = Date.now,
    private readonly answerMs = ANSWER_MS,
  ) {}

  /** True when this host saw the event first among every linked host it reached, so it is the one to notify. */
  async claim(id: string): Promise<boolean> {
    const mine: Claim = { id, hostId: this.hostId, at: this.now() }
    if (this.record(mine, false).hostId !== this.hostId) return false
    const answers = await Promise.all(
      this.links.list().map(async (link) => {
        try {
          const answer = await Promise.race([
            this.links.invoke(link.id, 'hostNotices.claim', [mine]),
            new Promise((_, reject) => setTimeout(() => reject(new Error('No answer')), this.answerMs).unref?.()),
          ])
          return answerSchema.parse(answer).first
        } catch {
          return true
        }
      }),
    )
    // Another host's earlier sighting may have arrived meanwhile and taken this one's place.
    const first = answers.every(Boolean) && this.kept().find((entry) => entry.id === id)?.hostId === this.hostId
    if (first) this.save(this.kept().map((entry) => (entry.id === id ? { ...entry, settled: true } : entry)))
    return first
  }

  /** A linked host's sighting of an event: whether it was the first one this host knows of. */
  receive(input: unknown): { first: boolean } {
    const claim = claimSchema.parse(input)
    return { first: this.record(claim, true).hostId === claim.hostId }
  }

  private kept(): Kept[] {
    return this.host.getState<Kept[]>(STATE_KEY, [])
  }

  private save(kept: Kept[]) {
    this.host.setState(STATE_KEY, kept.slice(-REMEMBERED))
  }

  /**
   * Keeps the first sighting heard of and returns the one that stands. A linked host's earlier sighting replaces only
   * this host's own claim still being asked about, the one case where two hosts asked each other at once.
   */
  private record(claim: Claim, remote: boolean): Claim {
    const kept = this.kept()
    const known = kept.find((entry) => entry.id === claim.id)
    const replaces = !known || (remote && known.hostId === this.hostId && !known.settled && before(claim, known))
    if (!replaces) return known
    this.save([...kept.filter((entry) => entry !== known), claim])
    return claim
  }
}
