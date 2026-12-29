import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDb, type Db } from '../src/db'
import { SessionSearch } from '../src/memory/sessionSearch'
import {
  LinkedThreads,
  linkedThreadRead,
  readRefusal,
  THREADS_CLOSED,
  ThreadReadsForHosts,
  type ThreadReader,
} from '../src/background/linkedThreads'

const THREAD = '11111111-2222-4333-8444-555555555555'
const ABSENT = '99999999-2222-4333-8444-555555555555'
const work = { id: 'w', name: 'Work', email: 'dev@work.example' }
const home = { id: 'h', name: 'Personal', email: 'dev@home.example' }
const reader = (over: Partial<ThreadReader> = {}): ThreadReader => ({
  remotes: ['https://git.example/team/app'],
  identity: work,
  separate: false,
  ...over,
})
const elsewhere = ['https://git.example/team/other']

let db: Db
let target: ThreadReader
let recallOn: boolean
let calls: { host: string; method: string; args: unknown[] }[]
/** What each linked host does with a call; "birch" has the thread. */
let hosts: Record<string, (method: string, args: unknown[]) => unknown>

beforeEach(() => {
  db = openDb(':memory:')
  db.exec(`INSERT INTO projects(id,name,created_at) VALUES ('p','App',1);
    INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('${THREAD}','p','Tidy the parser','current','idle',1);
    INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at,parent_session_id) VALUES
      ('first','${THREAD}','codex','/tmp','idle',1,NULL),('last','${THREAD}','codex','/tmp','idle',2,NULL);`)
  const say = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
  say.run('first', 1, JSON.stringify({ kind: 'text', text: 'Earlier words' }))
  say.run('last', 1, JSON.stringify({ kind: 'thinking', text: 'private reasoning' }))
  say.run('last', 2, JSON.stringify({ kind: 'text', text: `Used the key ghp_${'a'.repeat(36)}` }))
  target = reader()
  recallOn = true
  calls = []
  const reads = new ThreadReadsForHosts({
    projectOf: (id) => (id === THREAD ? 'p' : null),
    readerOf: () => target,
    status: (threadId) => ({
      threadId,
      title: 'Tidy the parser',
      project: 'App',
      state: 'completed',
      latest: 'Parser tidied',
    }),
    history: new SessionSearch(db, () => recallOn),
  })
  hosts = {
    alder: (method) => {
      if (method === 'hostThreads.find') return false
      throw new Error('alder was asked to read')
    },
    birch: (method, args) =>
      method === 'hostThreads.find'
        ? reads.has(args[0] as string)
        : reads.read(linkedThreadRead.parse(JSON.parse(JSON.stringify(args[0])))),
  }
})
afterEach(() => db.close())

const linked = (asking: ThreadReader = reader(), startedOn?: (id: string) => string | null) =>
  new LinkedThreads(
    {
      list: () => Object.keys(hosts).map((name) => ({ id: name, name })) as never,
      invoke: async (host: string, method: string, args: unknown[]) => {
        calls.push({ host, method, args })
        return hosts[host]!(method, args)
      },
    },
    () => asking,
    startedOn,
  )
const wanted = { startSeq: 1, limit: 5 }
const offline = () => {
  throw new Error('connect ECONNREFUSED')
}
const old = () => {
  throw new Error('Unknown method hostThreads.find')
}

describe('a thread on a linked host', () => {
  it('is recalled from the host that has it, without reasoning or secrets, naming the host', async () => {
    const read = await linked().recall(`ramu-thread:${THREAD}`, 'here', 'repository', wanted)
    expect(read).toMatchObject({ host: 'birch', title: 'Tidy the parser', sessionId: 'last' })
    const text = JSON.stringify(read)
    expect(text).toContain('Used the key')
    expect(text).not.toContain('ghp_')
    expect(text).not.toContain('private reasoning')
    // A link to one event reads the session it names.
    const event = await linked().recall(`ramu-thread:${THREAD}/first/1`, 'here', 'repository', wanted)
    expect(JSON.stringify(event)).toContain('Earlier words')
  })

  it('tells hosts without the thread nothing but its id', async () => {
    await linked().status(THREAD, 'here', 'all')
    expect(calls.filter((call) => call.host === 'alder')).toEqual([
      { host: 'alder', method: 'hostThreads.find', args: [THREAD] },
    ])
  })

  it('gives its state, and says it can only be read', async () => {
    expect(await linked().status(THREAD, 'here', 'all')).toMatchObject({
      threadId: THREAD,
      host: 'birch',
      state: 'completed',
      latest: 'Parser tidied',
      next: expect.stringContaining('not message or change'),
    })
  })

  it('needs scope all for another repository, and says so only then', async () => {
    const other = linked(reader({ remotes: elsewhere }))
    await expect(other.recall(THREAD, 'here', 'repository', wanted)).rejects.toThrow('Pass scope "all"')
    expect(await other.recall(THREAD, 'here', 'all', wanted)).toMatchObject({ host: 'birch' })
  })

  it('is refused for another identity without its title or text, whichever host keeps them apart', async () => {
    for (const [asking, there] of [
      [reader({ separate: true, identity: home, remotes: elsewhere }), reader()],
      [reader({ identity: home }), reader({ separate: true })],
    ] as const) {
      target = there
      const refused = await linked(asking)
        .recall(THREAD, 'here', 'all', wanted)
        .catch((error: Error) => error.message)
      expect(refused).toContain('another identity')
      expect(refused).not.toContain('Tidy')
    }
  })

  it('respects recall being off there, and still gives the state', async () => {
    recallOn = false
    await expect(linked().recall(THREAD, 'here', 'all', wanted)).rejects.toThrow('turned off on the linked host birch')
    expect(await linked().status(THREAD, 'here', 'all')).toMatchObject({ state: 'completed' })
  })

  it('says which hosts were asked, which are away and which are too old', async () => {
    await expect(linked().status(ABSENT, 'here', 'all')).rejects.toThrow(
      "isn't on this host or on alder, birch. It was deleted, or it is on a host that is not linked",
    )
    hosts = { alder: hosts.alder!, birch: offline, cedar: old }
    await expect(linked().status(THREAD, 'here', 'all')).rejects.toThrow(
      "isn't on this host or on alder. It may be on birch, which can't be reached now; try again once online. It may be on cedar, which runs an earlier Ramu",
    )
    hosts = {}
    await expect(linked().status(THREAD, 'here', 'all')).rejects.toThrow('no other host is linked')
  })

  it('names the switch to turn on when a host does not let this one read threads', async () => {
    const birch = hosts.birch!
    hosts.birch = () => {
      throw new Error(THREADS_CLOSED)
    }
    await expect(linked().status(THREAD, 'p', 'repository')).rejects.toThrow(
      /may be on birch, which doesn't let this host read threads yet\. .*on birch, turn on "Can read threads here by link"/,
    )
    // Turned off after the thread was found there.
    hosts.birch = birch
    const reader = linked()
    await reader.status(THREAD, 'p', 'repository')
    hosts.birch = () => {
      throw new Error(THREADS_CLOSED)
    }
    await expect(reader.status(THREAD, 'p', 'repository')).rejects.toThrow(/turn on "Can read threads here by link"/)
  })

  it('names the host it was found on before when that host is away', async () => {
    const threads = linked()
    await threads.status(THREAD, 'here', 'all')
    hosts.birch = offline
    await expect(threads.status(THREAD, 'here', 'all')).rejects.toThrow(
      "is on the linked host birch, which can't be reached now",
    )
    await expect(linked(reader(), () => 'birch').status(THREAD, 'here', 'all')).rejects.toThrow('linked host birch')
  })

  it('is not looked for by a title or a shortened id', async () => {
    await expect(linked().recall('Tidy the parser', 'here', 'all', wanted)).rejects.toThrow('its whole id or its link')
    expect(calls).toEqual([])
  })
})

describe('the context of a message with a link', () => {
  it('names the host of a thread that is not here, and asks nobody about one that is', async () => {
    const link = `See [the parser](ramu-thread:${THREAD}).`
    expect(await linked().hint(link, () => false)).toBe(
      `The thread ramu-thread:${THREAD} is on the linked host "birch". session_recall and thread_status read it there with that link.`,
    )
    calls = []
    expect(await linked().hint(link, () => true)).toBe('')
    expect(await linked().hint('No link here', () => false)).toBe('')
    expect(calls).toEqual([])
  })

  it('does not hold the message for a host that does not answer', async () => {
    hosts = { birch: () => new Promise(() => {}) }
    const from = Date.now()
    expect(await linked().hint(`ramu-thread:${THREAD}`, () => false)).toBe('')
    expect(Date.now() - from).toBeLessThan(4000)
  })
})

it('knows one identity on two hosts by its id, or by its name and Git email', () => {
  const asking = reader({ remotes: elsewhere })
  const there = (identity: ThreadReader['identity']) => reader({ separate: true, identity })
  expect(readRefusal(asking, there({ ...home, id: 'w' }), 'all')).toBeNull()
  expect(readRefusal(asking, there({ id: 'x', name: 'work', email: 'DEV@work.example' }), 'all')).toBeNull()
  expect(readRefusal(asking, there({ id: 'x', name: 'Work', email: 'dev@else.example' }), 'all')).toBe('identity')
  expect(readRefusal(asking, there(null), 'all')).toBe('identity')
  // An identity refusal comes first, so a scope message never hints at a thread it could not read anyway.
  expect(readRefusal(asking, there(home), 'repository')).toBe('identity')
})
