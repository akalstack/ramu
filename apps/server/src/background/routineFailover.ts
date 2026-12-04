import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  TAKEOVER_SILENCE_MS,
  effectiveStandby,
  takeoverDecision,
  yieldsTo,
  type WitnessAnswer,
} from '@ramu/shared/routineFailover'
import type { AgentHostSummary, AgentSettings, RoutineCopy, RoutineFailoverStatus } from '@ramu/shared/types'
import type { Db } from '../db'
import type { Workspace } from '../workspace/workspace'
import { routineTransferSchema, type RoutineTransfer, type ScheduleService } from './schedules'

/** A copy is sent again this often even when nothing changed, so the standby knows its host is still there. */
const HEARTBEAT_MS = 5 * 60_000
/** Which host a pairing speaks for, bound the first time it names itself, so it cannot later speak for another. */
const DEVICE_HOSTS = 'routine-host-devices'

type Access = AgentSettings['access']
const sender = z.object({ hostId: z.string().min(1).max(100), hostName: z.string().max(80) })
const transferMessage = sender.extend({ transfer: routineTransferSchema })
const helloAnswer = z.object({ hostId: z.string().min(1).max(100), keepsWorking: z.boolean() })
const termAnswer = z.object({ term: z.number().int().min(0) })
const reachableAnswer = z.object({ reached: z.boolean().nullable() })

/** The linked hosts this host can call; `AgentHostService` in the server. */
export interface FailoverLinks {
  list(): AgentHostSummary[]
  invoke(id: string, method: string, args: unknown[]): Promise<unknown>
  learnHostId(id: string, hostId: string): void
}

/** This host as routines name it. */
export interface FailoverSelf {
  hostId: string
  name(): string
  /** Runs as a service or stays awake, so it keeps working while the person is away. */
  keepsWorking(): boolean
}

/** A paired host calling here: its device id and the most access this host allows it. */
export interface FailoverCaller {
  id: string
  maxAccess?: Access
}

interface CopyRow {
  id: string
  host_id: string
  term: number
  data: string
  received_at: number
  last_reached_at: number
}
interface StoredCopy {
  hostName: string
  ceiling: Access
  transfer: RoutineTransfer
  /** Why the last takeover could not happen, such as a project this host does not have. */
  error?: string
}

/**
 * Keeps routines running when the host they run on goes offline. The host running a routine sends its standby a copy
 * whenever it changes and every few minutes; the standby takes it over only when it and another linked host both cannot
 * reach that host, at a higher term, and a host that learns of a higher term for a routine it runs stops running it.
 */
export class RoutineFailover {
  private readonly keepsWorking = new Map<string, boolean>()
  private readonly reachedAt = new Map<string, number>()
  private readonly sent = new Map<string, { digest: string; at: number }>()
  private ticking = false

  constructor(
    private readonly db: Db,
    private readonly workspace: Workspace,
    private readonly schedules: ScheduleService,
    private readonly links: FailoverLinks,
    private readonly self: FailoverSelf,
    private readonly changed: () => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** What a linked host learns by asking: who this host is and whether it keeps working while away. */
  hello(): { hostId: string; hostName: string; keepsWorking: boolean } {
    return { hostId: this.self.hostId, hostName: this.self.name(), keepsWorking: this.self.keepsWorking() }
  }

  private bind(caller: FailoverCaller, hostId: string): void {
    const bound = this.workspace.getAppState<Record<string, string>>(DEVICE_HOSTS, {})
    if (bound[caller.id] && bound[caller.id] !== hostId)
      throw new Error('This pairing belongs to another host. Pair that host again.')
    if (!bound[caller.id]) this.workspace.setAppState(DEVICE_HOSTS, { ...bound, [caller.id]: hostId })
  }

  /** The linked hosts whose durable id is known, with whether each keeps working while away. */
  private known(): { id: string; hostId: string; name: string; keepsWorking: boolean }[] {
    return this.links.list().flatMap((link) =>
      link.hostId
        ? [
            {
              id: link.id,
              hostId: link.hostId,
              name: link.name,
              keepsWorking: this.keepsWorking.get(link.id) ?? false,
            },
          ]
        : [],
    )
  }

  private standbyOf(standbyHostId: string | null | undefined): string | null {
    return effectiveStandby(standbyHostId, this.known())
  }

  /**
   * A linked host's copy of a routine it runs, sent because this host is its standby. Answers the highest term this
   * host knows for it, so a host that was offline while this one took over learns it no longer runs the routine.
   */
  receive(caller: FailoverCaller, input: unknown): { term: number } {
    const { hostId, hostName, transfer } = transferMessage.parse(input)
    this.bind(caller, hostId)
    const local = this.schedules.find(transfer.id)
    if (local) {
      const term = local.term ?? 0
      // Only the host this routine names as standby can have taken it over; nobody else's term counts.
      if (!yieldsTo(term, transfer.term) || this.standbyOf(local.standbyHostId) !== hostId) return { term }
      this.schedules.delete(local.id)
    }
    const stored = this.db.prepare('SELECT term FROM routine_copies WHERE id=?').get(transfer.id) as
      { term: number } | undefined
    if (stored && stored.term > transfer.term) return { term: stored.term }
    const copy: StoredCopy = { hostName, ceiling: caller.maxAccess ?? 'edits', transfer }
    const now = this.now()
    this.db
      .prepare(
        'INSERT INTO routine_copies VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET host_id=excluded.host_id, term=excluded.term, data=excluded.data, received_at=excluded.received_at, last_reached_at=excluded.last_reached_at',
      )
      .run(transfer.id, hostId, transfer.term, JSON.stringify(copy), now, now)
    this.changed()
    return { term: transfer.term }
  }

  /** A linked host moves a routine here: it runs here from now at the next term, and that host removes its own. */
  adopt(caller: FailoverCaller, input: unknown): { id: string } {
    const { hostId, transfer } = transferMessage.parse(input)
    this.bind(caller, hostId)
    const adopted = this.schedules.adopt(
      transfer,
      { term: transfer.term + 1, ceiling: caller.maxAccess ?? 'edits' },
      this.now(),
    )
    this.db.prepare('DELETE FROM routine_copies WHERE id=?').run(adopted.id)
    this.changed()
    return { id: adopted.id }
  }

  /** Whether this host can reach that one now; null when it is not linked here, so it cannot tell. */
  async reachable(hostId: string): Promise<{ reached: boolean | null }> {
    const link = this.known().find((entry) => entry.hostId === hostId)
    if (!link) return { reached: null }
    return { reached: await this.probe(link.id) }
  }

  /** Asks a linked host who it is; true when it answered. */
  private async probe(linkId: string): Promise<boolean> {
    try {
      const answer = helloAnswer.parse(await this.links.invoke(linkId, 'hostRoutines.hello', []))
      this.links.learnHostId(linkId, answer.hostId)
      this.keepsWorking.set(linkId, answer.keepsWorking)
      this.reachedAt.set(answer.hostId, this.now())
      return true
    } catch {
      return false
    }
  }

  /** Where each routine here would fail over to, the linked hosts it could move to, and the copies kept here. */
  status(): RoutineFailoverStatus {
    const copies = this.db
      .prepare('SELECT * FROM routine_copies ORDER BY received_at DESC')
      .all() as unknown as CopyRow[]
    return {
      hostId: this.self.hostId,
      hostName: this.self.name(),
      links: this.links.list().map((link) => ({
        id: link.id,
        name: link.name,
        ...(link.hostId ? { hostId: link.hostId } : {}),
        keepsWorking: this.keepsWorking.get(link.id) ?? false,
      })),
      standbys: Object.fromEntries(
        this.schedules
          .list()
          .map((schedule) => [
            schedule.id,
            schedule.rule.kind === 'webhook' ? null : this.standbyOf(schedule.standbyHostId),
          ]),
      ),
      copies: copies.map((row) => this.summary(row)),
    }
  }

  private summary(row: CopyRow): RoutineCopy {
    const copy = JSON.parse(row.data) as StoredCopy
    return {
      id: row.id,
      name: copy.transfer.routine.name,
      hostId: row.host_id,
      hostName: copy.hostName,
      term: row.term,
      state: copy.transfer.state,
      nextRunAt: copy.transfer.nextRunAt,
      timezone: copy.transfer.routine.timezone,
      lastReachedAt: Math.max(row.last_reached_at, this.reachedAt.get(row.host_id) ?? 0),
      ...(copy.error ? { error: copy.error } : {}),
    }
  }

  /** Moves a routine with its state to a linked host: created there first, then removed here. */
  async move(id: string, linkId: string): Promise<void> {
    const transfer = this.schedules.transferable(id)
    if (!transfer) throw new Error('A routine started by webhooks stays on its host, since senders use its address.')
    if (!this.links.list().some((link) => link.id === linkId)) throw new Error('That host is no longer linked.')
    await this.links.invoke(linkId, 'hostRoutines.adopt', [
      { hostId: this.self.hostId, hostName: this.self.name(), transfer },
    ])
    this.schedules.delete(id)
    this.sent.delete(id)
  }

  /** Moves a routine that was taken over back to the host it ran on, once that host is reachable. */
  async moveBack(id: string): Promise<void> {
    const from = this.schedules.get(id).movedFrom
    if (!from) throw new Error('This routine did not move here while its host was offline.')
    const link = this.known().find((entry) => entry.hostId === from.hostId)
    if (!link) throw new Error(`${from.hostName} is not linked to this host. Link it in Settings first.`)
    await this.move(id, link.id)
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      await Promise.all(this.links.list().map((link) => this.probe(link.id)))
      await this.sendCopies()
      await this.watchCopies()
    } finally {
      this.ticking = false
    }
  }

  /** Sends each routine's copy to its standby when it changed or the heartbeat is due, and stops on a higher term. */
  private async sendCopies(): Promise<void> {
    const now = this.now()
    for (const schedule of this.schedules.list()) {
      const standby = schedule.rule.kind === 'webhook' ? null : this.standbyOf(schedule.standbyHostId)
      const link = standby ? this.known().find((entry) => entry.hostId === standby) : undefined
      const transfer = link ? this.schedules.transferable(schedule.id) : null
      if (!link || !transfer) continue
      const digest = createHash('sha256')
        .update(`${link.hostId}\n${JSON.stringify(transfer)}`)
        .digest('hex')
      const last = this.sent.get(schedule.id)
      if (last?.digest === digest && now - last.at < HEARTBEAT_MS) continue
      try {
        const answer = termAnswer.parse(
          await this.links.invoke(link.id, 'hostRoutines.sync', [
            { hostId: this.self.hostId, hostName: this.self.name(), transfer },
          ]),
        )
        this.sent.set(schedule.id, { digest, at: now })
        // The standby took the routine over while this host was away; it runs there now, and this host stands by.
        if (yieldsTo(transfer.term, answer.term)) {
          this.schedules.delete(schedule.id)
          this.sent.delete(schedule.id)
        }
      } catch {
        // Offline or an older Ramu: the next tick tries again.
      }
    }
  }

  /** Takes over each routine whose host has been unreachable long enough, when another host confirms it. */
  private async watchCopies(): Promise<void> {
    const rows = this.db.prepare('SELECT * FROM routine_copies').all() as unknown as CopyRow[]
    for (const row of rows) {
      const copy = JSON.parse(row.data) as StoredCopy
      if (copy.transfer.state !== 'active') continue
      const now = this.now()
      const lastReachedAt = Math.max(row.last_reached_at, this.reachedAt.get(row.host_id) ?? 0)
      // Others are asked only once this host itself has been silent long enough.
      if (now - lastReachedAt < TAKEOVER_SILENCE_MS) continue
      const witnesses = this.known().filter((entry) => entry.hostId !== row.host_id)
      const answers = await Promise.all(witnesses.map((witness) => this.witness(witness.id, row.host_id)))
      if (!takeoverDecision({ lastReachedAt, now, witnesses: answers }).take) continue
      this.takeOver(row, copy)
    }
  }

  private async witness(linkId: string, hostId: string): Promise<WitnessAnswer> {
    try {
      const { reached } = reachableAnswer.parse(await this.links.invoke(linkId, 'hostRoutines.reachable', [hostId]))
      return reached === null ? 'no-answer' : reached ? 'reached' : 'unreached'
    } catch {
      return 'no-answer'
    }
  }

  private takeOver(row: CopyRow, copy: StoredCopy): void {
    try {
      this.schedules.adopt(
        copy.transfer,
        {
          term: row.term + 1,
          ceiling: copy.ceiling,
          movedFrom: { hostId: row.host_id, hostName: copy.hostName, at: this.now() },
          // The host it ran on becomes its standby, so a copy goes back there once it returns.
          standbyHostId: row.host_id,
        },
        this.now(),
      )
      this.db.prepare('DELETE FROM routine_copies WHERE id=?').run(row.id)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.db
        .prepare('UPDATE routine_copies SET data=? WHERE id=?')
        .run(JSON.stringify({ ...copy, error: message } satisfies StoredCopy), row.id)
    }
    this.changed()
  }
}
