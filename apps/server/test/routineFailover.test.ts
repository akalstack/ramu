import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { ScheduleService } from '../src/background/schedules'
import { RoutineFailover, type FailoverLinks } from '../src/background/routineFailover'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type ScheduleInput } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'

const at = (s: string) => Date.parse(s)
const MINUTE = 60_000

interface Host {
  name: string
  db: Db
  ws: Workspace
  schedules: ScheduleService
  failover: RoutineFailover
  keepsWorking: boolean
  /** How many copies this host sent. */
  synced: number
}

let dir: string
let clock: number
let hosts: Map<string, Host>
/** Pairs of hosts that cannot reach each other; a host in `down` reaches nobody. */
let cut: Set<string>
let down: Set<string>

const reaches = (from: string, to: string) =>
  !down.has(from) && !down.has(to) && !cut.has(`${from}>${to}`) && !cut.has(`${to}>${from}`)

/** Links `from` to each named host, delivering calls the way the host-to-host socket does. */
function linksOf(from: string, to: string[], ceiling: 'edits' | 'auto' | 'full'): FailoverLinks {
  return {
    list: () =>
      to.map((name) => ({
        id: `link-${name}`,
        name,
        hostId: name,
        address: '',
        deviceId: '',
        expiresAt: null,
        addedAt: 0,
      })),
    learnHostId: () => {},
    invoke: async (id, method, args) => {
      const name = id.slice('link-'.length)
      const target = hosts.get(name)
      if (!target || !reaches(from, name)) throw new Error('offline')
      const caller = { id: `device-${from}`, maxAccess: ceiling }
      if (method === 'hostRoutines.hello') return target.failover.hello()
      if (method === 'hostRoutines.sync') {
        hosts.get(from)!.synced++
        return target.failover.receive(caller, args[0])
      }
      if (method === 'hostRoutines.adopt') return target.failover.adopt(caller, args[0])
      if (method === 'hostRoutines.reachable') return await target.failover.reachable(args[0] as string)
      throw new Error(`Unknown method ${method}`)
    },
  }
}

function addHost(
  name: string,
  links: string[],
  options: { keepsWorking?: boolean; ceiling?: 'edits' | 'auto' | 'full' } = {},
) {
  const db = openDb(':memory:')
  const ws = new Workspace(db, join(dir, name))
  const agents = {
    validateSettings: async () => {},
    startReviewed: vi.fn(() => ({ id: 'session' })),
    get: () => ({ id: 'session', state: 'running' }),
    isRecoveryPending: () => false,
    providerWait: () => null,
    autoResumeOf: () => true,
    getGoal: () => null,
    queued: () => [],
  } as unknown as AgentService
  const schedules = new ScheduleService(db, ws, agents, () => {})
  const host: Host = { name, db, ws, schedules, keepsWorking: options.keepsWorking ?? true, synced: 0 } as Host
  host.failover = new RoutineFailover(
    db,
    ws,
    schedules,
    linksOf(name, links, options.ceiling ?? 'full'),
    { hostId: name, name: () => name, keepsWorking: () => host.keepsWorking },
    () => {},
    () => clock,
  )
  hosts.set(name, host)
  return host
}

const routine = (extra: Partial<ScheduleInput> = {}): ScheduleInput => ({
  name: 'CI watch',
  prompt: 'Check CI',
  projectId: NO_PROJECT,
  timezone: 'UTC',
  rule: { kind: 'daily', time: '09:00' },
  missedPolicy: 'latest',
  settings: { ...DEFAULT_AGENT_SETTINGS, access: 'full' },
  ...extra,
})

/** server runs the routine, mini stands by, and laptop is a third linked host that can witness. */
function threeHosts() {
  const server = addHost('server', ['mini', 'laptop'])
  const mini = addHost('mini', ['server', 'laptop'])
  const laptop = addHost('laptop', ['server', 'mini'], { keepsWorking: false })
  return { server, mini, laptop }
}

const tickAll = async () => {
  for (const host of hosts.values()) if (!down.has(host.name)) await host.failover.tick()
}

function setup() {
  dir = mkdtempSync(join(tmpdir(), 'ramu-failover-'))
  clock = at('2026-10-10T08:00:00Z')
  hosts = new Map()
  cut = new Set()
  down = new Set()
}
afterEach(() => {
  for (const host of hosts.values()) host.db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('standby copies', () => {
  it('sends the copy to the standby that keeps working while away, again only when it changes', async () => {
    setup()
    const { server, mini, laptop } = threeHosts()
    const saved = server.schedules.save(routine(), undefined, clock)
    await tickAll()
    expect(server.failover.status().standbys[saved.id]).toBe('mini')
    expect(mini.failover.status().copies).toMatchObject([{ id: saved.id, hostId: 'server', name: 'CI watch', term: 0 }])
    expect(laptop.failover.status().copies).toEqual([])
    // The copy is not runnable on the standby.
    expect(mini.schedules.list()).toEqual([])
    const sent = server.synced
    await server.failover.tick()
    expect(server.synced).toBe(sent)
    server.schedules.save(routine({ name: 'CI watch on main' }), saved.id, clock)
    await server.failover.tick()
    expect(mini.failover.status().copies[0]?.name).toBe('CI watch on main')
  })

  it('has no standby when none is chosen or none keeps working while away', async () => {
    setup()
    const { server, mini } = threeHosts()
    mini.keepsWorking = false
    const auto = server.schedules.save(routine(), undefined, clock)
    const none = server.schedules.save(routine({ standbyHostId: null }), undefined, clock)
    await tickAll()
    expect(server.failover.status().standbys).toEqual({ [auto.id]: null, [none.id]: null })
    expect(mini.failover.status().copies).toEqual([])
  })

  it('keeps no copy of a webhook routine and refuses to move it', async () => {
    setup()
    const { server, mini } = threeHosts()
    const hook = server.schedules.save(
      routine({
        rule: {
          kind: 'webhook',
          source: 'generic',
          filters: [],
          signature: null,
          replayKey: null,
          coalesceKey: null,
          coalesceSeconds: 120,
          fields: [],
        },
      }),
      undefined,
      clock,
    )
    await tickAll()
    expect(mini.failover.status().copies).toEqual([])
    await expect(server.failover.move(hook.id, 'link-mini')).rejects.toThrow(/webhooks/)
  })
})

describe('takeover', () => {
  async function standingBy() {
    setup()
    const hosts = threeHosts()
    const saved = hosts.server.schedules.save(routine(), undefined, clock)
    await tickAll()
    return { ...hosts, id: saved.id }
  }

  it('takes over only after ten silent minutes confirmed by another host, at a higher term', async () => {
    const { mini, id } = await standingBy()
    down.add('server')
    clock += 5 * MINUTE
    await tickAll()
    expect(mini.schedules.list()).toEqual([])
    clock += 6 * MINUTE
    await tickAll()
    expect(mini.schedules.get(id)).toMatchObject({
      term: 1,
      standbyHostId: 'server',
      movedFrom: { hostId: 'server', hostName: 'server' },
    })
    expect(mini.failover.status().copies).toEqual([])
  })

  it('stays standby while another host still reaches the routine host', async () => {
    const { mini } = await standingBy()
    cut.add('server>mini')
    clock += 11 * MINUTE
    await tickAll()
    expect(mini.schedules.list()).toEqual([])
  })

  it('never takes over after losing its own network', async () => {
    const { mini } = await standingBy()
    down.add('mini')
    clock += 11 * MINUTE
    await mini.failover.tick()
    expect(mini.schedules.list()).toEqual([])
  })

  it('needs a witness besides itself', async () => {
    setup()
    const server = addHost('server', ['mini'])
    const mini = addHost('mini', ['server'])
    server.schedules.save(routine(), undefined, clock)
    await tickAll()
    expect(mini.failover.status().copies).toHaveLength(1)
    down.add('server')
    clock += 11 * MINUTE
    await tickAll()
    expect(mini.schedules.list()).toEqual([])
  })

  it('makes the returning host stop running the routine and stand by for it', async () => {
    const { server, mini, id } = await standingBy()
    down.add('server')
    clock += 11 * MINUTE
    await tickAll()
    down.delete('server')
    clock += MINUTE
    await server.failover.tick()
    expect(server.schedules.list()).toEqual([])
    await mini.failover.tick()
    expect(server.failover.status().copies).toMatchObject([{ id, hostId: 'mini', term: 1 }])
    expect(mini.schedules.get(id).term).toBe(1)
  })

  it('ignores a higher term from a host that is not the routine standby', async () => {
    const { server, laptop, id } = await standingBy()
    const transfer = { ...server.schedules.transferable(id)!, term: 5 }
    // laptop claims to have taken it over, but server names mini as its standby.
    expect(
      server.failover.receive({ id: 'device-laptop' }, { hostId: 'laptop', hostName: 'laptop', transfer }),
    ).toEqual({
      term: 0,
    })
    expect(server.schedules.get(id).term ?? 0).toBe(0)
    expect(laptop.schedules.list()).toEqual([])
  })
})

describe('runs after a takeover', () => {
  it('skips an occurrence the old host already started', async () => {
    setup()
    const { server, mini } = threeHosts()
    const saved = server.schedules.save(routine(), undefined, clock)
    clock = at('2026-10-10T09:00:30Z')
    await server.schedules.tick(clock)
    expect(server.schedules.runs(saved.id)).toMatchObject([{ status: 'running', term: 0 }])
    await tickAll()
    down.add('server')
    clock += 11 * MINUTE
    await tickAll()
    expect(mini.schedules.get(saved.id).nextRunAt).toBe(at('2026-10-11T09:00:00Z'))
    await mini.schedules.tick(clock)
    expect(mini.schedules.runs(saved.id)).toEqual([])
  })

  it('runs a missed occurrence once at the new term', async () => {
    setup()
    const { server, mini } = threeHosts()
    const saved = server.schedules.save(routine(), undefined, clock)
    await tickAll()
    down.add('server')
    clock = at('2026-10-10T09:15:00Z')
    await tickAll()
    expect(mini.schedules.get(saved.id).nextRunAt).toBe(at('2026-10-10T09:00:00Z'))
    await mini.schedules.tick(clock)
    await mini.schedules.tick(clock + MINUTE)
    expect(mini.schedules.runs(saved.id)).toMatchObject([{ dueAt: at('2026-10-10T09:00:00Z'), term: 1 }])
    expect(mini.schedules.get(saved.id).nextRunAt).toBe(at('2026-10-11T09:00:00Z'))
  })
})

describe('move', () => {
  it('moves a routine with its state to a linked host, into the project of the same name', async () => {
    setup()
    const server = addHost('server', ['mini'])
    const mini = addHost('mini', ['server'], { ceiling: 'edits' })
    server.db.exec("INSERT INTO projects (id, name, created_at) VALUES ('shop-on-server', 'Shop', 0)")
    mini.db.exec("INSERT INTO projects (id, name, created_at) VALUES ('shop-on-mini', 'shop', 0)")
    const saved = server.schedules.save(routine({ projectId: 'shop-on-server' }), undefined, clock)
    await server.failover.move(saved.id, 'link-mini')
    expect(server.schedules.list()).toEqual([])
    expect(mini.schedules.get(saved.id)).toMatchObject({
      name: 'CI watch',
      projectId: 'shop-on-mini',
      term: 1,
      nextRunAt: saved.nextRunAt,
    })
  })

  it('caps the access of a moved routine at what the receiving host allows', async () => {
    setup()
    const server = addHost('server', ['mini'], { ceiling: 'edits' })
    const mini = addHost('mini', ['server'])
    const saved = server.schedules.save(routine(), undefined, clock)
    await server.failover.move(saved.id, 'link-mini')
    expect(mini.schedules.get(saved.id).settings.access).toBe('edits')
  })

  it('refuses a routine whose project the new host does not have, and keeps it here', async () => {
    setup()
    const server = addHost('server', ['mini'])
    addHost('mini', ['server'])
    server.db.exec("INSERT INTO projects (id, name, created_at) VALUES ('shop', 'Shop', 0)")
    const saved = server.schedules.save(routine({ projectId: 'shop' }), undefined, clock)
    await expect(server.failover.move(saved.id, 'link-mini')).rejects.toThrow(/No project here is named "Shop"/)
    expect(server.schedules.get(saved.id).name).toBe('CI watch')
  })

  it('moves a routine taken over back to its host', async () => {
    setup()
    const { server, mini } = threeHosts()
    const saved = server.schedules.save(routine(), undefined, clock)
    await tickAll()
    down.add('server')
    clock += 11 * MINUTE
    await tickAll()
    down.delete('server')
    await mini.failover.moveBack(saved.id)
    expect(mini.schedules.list()).toEqual([])
    expect(server.schedules.get(saved.id)).toMatchObject({ term: 2 })
    expect(server.schedules.get(saved.id).movedFrom).toBeUndefined()
  })
})
