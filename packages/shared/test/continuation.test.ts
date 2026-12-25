import { describe, expect, it, vi } from 'vitest'
import { translate } from '../src/i18n'
import {
  broughtBack,
  CHAT_BLOCKS,
  chatStays,
  losesInstructions,
  checkpointBrief,
  continuable,
  type CheckpointCopy,
  continuationGroup,
  continuedFrom,
  continueOnHost,
  latestReply,
  matchProject,
  prepareTargets,
  rankHosts,
  startTargets,
  remoteKey,
  type TargetPlan,
} from '../src/continuation'

it('treats SSH and HTTPS forms of a remote as one repository', () => {
  expect(remoteKey('git@github.com:acme/app.git')).toBe(remoteKey('https://github.com/acme/app'))
})

it('matches by remote, and offers a same-named project only as a choice', () => {
  const repo = { remoteUrl: 'git@github.com:acme/app.git', repoName: 'app' }
  expect(
    matchProject(repo, [
      { id: 'a', name: 'app', remotes: ['https://github.com/other/app'] },
      { id: 'b', name: 'renamed', remotes: ['https://github.com/acme/app.git'] },
    ]),
  ).toEqual({ projectId: 'b', name: 'renamed', by: 'remote' })
  expect(matchProject(repo, [{ id: 'a', name: 'App', remotes: [] }])?.by).toBe('name')
  expect(matchProject(repo, [{ id: 'a', name: 'other', remotes: [] }])).toBeNull()
})

it('links a continued thread to its original through its group id', () => {
  expect(continuedFrom({ groupId: continuationGroup('h', 't', 'k') })).toEqual({ hostId: 'h', taskId: 't' })
  expect(continuedFrom({ groupId: 'plain' })).toBeNull()
  expect(continuedFrom(null)).toBeNull()
})

it('brings back the last visible reply, not a helper’s', () => {
  const events = [
    { event: { kind: 'text', text: 'first' } },
    { event: { kind: 'text', text: 'second' } },
    { event: { kind: 'text', text: 'helper', agentId: 'x' } },
  ] as never
  expect(latestReply(events)).toBe('second')
  expect(broughtBack('vps', 'done')).toContain('continued thread on vps')
  expect(broughtBack('vps', 'done', true)).not.toMatch(/thread|checkout/)
})

const start = {
  key: 'k',
  from: { hostId: 'a', hostName: 'Mac', taskId: 't', title: 'Fix' },
  projectId: 'p',
  branch: 'main',
  prompt: 'go',
  settings: {} as never,
}

it('labels the original once, and a failed label leaves the started thread standing', async () => {
  const calls: string[] = []
  let failures = 2
  const invoke = vi.fn(async (hostId: string, method: string) => {
    calls.push(`${hostId}:${method}`)
    if (method === 'threads.noteContinued' && failures-- > 0) throw new Error('offline')
    return { taskId: 'new' }
  })
  await expect(continueOnHost(invoke, { id: 'b', name: 'vps' }, start)).resolves.toEqual({ taskId: 'new' })
  expect(calls).toEqual(['b:threads.continueHere', 'a:threads.noteContinued', 'a:threads.noteContinued'])
})

it('reports a refused start and labels nothing', async () => {
  const invoke = vi.fn(async () => ({ taskId: '', error: 'No model' }))
  await expect(continueOnHost(invoke, { id: 'b', name: 'vps' }, start)).rejects.toThrow('No model')
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('suggests a host whose platform the request names, then more memory free, and never one that reports nothing', () => {
  const host = (id: string, platform?: string, free = 0, low = false) => ({
    id,
    name: id,
    resources: platform
      ? { platform, memory: { totalBytes: 10, availableBytes: free }, low: low ? ({} as never) : null }
      : null,
  })
  const order = rankHosts(
    [host('mac', 'darwin', 9), host('vps', 'linux', 1, true), host('quiet')],
    'fails on Linux only',
  )
  expect(order.map((entry) => [entry.host.id, entry.suggested, entry.low])).toEqual([
    ['vps', true, true],
    ['mac', false, false],
    ['quiet', false, false],
  ])
})

it('starts on several hosts, and one failing leaves the others running', async () => {
  const invoke = vi.fn(async (hostId: string, method: string, ..._args: unknown[]) => {
    if (method === 'threads.continueHere' && hostId === 'bad') throw new Error('offline')
    return { taskId: `${hostId}-thread` }
  })
  const plan = { match: { projectId: 'p', name: 'app', by: 'remote' as const }, settings: {} as never, parent: '/' }
  const pack = {
    title: 'Fix',
    running: false,
    prompt: 'go',
    settings: {} as never,
    queued: 0,
    repo: { remoteUrl: 'u', repoName: 'app', branch: 'fix', commit: 'abc', dirtyFiles: 0, unpushed: 0, pushed: true },
    problem: null,
  }
  const target = (id: string) => ({ id, name: id, plan, useNamed: false, key: `${id}-key`, cloneId: `${id}-clone` })
  const outcomes = await startTargets(invoke, {
    pack,
    from: start.from,
    targets: [target('good'), target('bad')],
    note: '',
  })
  expect(outcomes).toEqual({ good: null, bad: 'offline' })
  const starts = invoke.mock.calls.filter(([, method]) => method === 'threads.continueHere')
  expect(starts.map(([, , input]) => (input as { key: string }).key)).toEqual(['good-key', 'bad-key'])
})

it('suggests a host whose name the request names', () => {
  const order = rankHosts(
    [
      { id: 'a', name: 'Office PC', resources: { memory: null, low: null, platform: 'linux' } },
      { id: 'b', name: 'GPU box', resources: { memory: null, low: null, platform: 'linux' } },
    ],
    'train it on the gpu',
  )
  expect(order.map((entry) => [entry.host.id, entry.suggested])).toEqual([
    ['b', true],
    ['a', false],
  ])
})

it('stores attached files on each target and starts there with the model picked for it', async () => {
  const invoke = vi.fn(async (hostId: string, _method: string, ..._args: unknown[]) => ({ taskId: `${hostId}-thread` }))
  const pack = {
    title: 'Fix',
    running: false,
    prompt: 'go',
    settings: {} as never,
    queued: 0,
    repo: { remoteUrl: 'u', repoName: 'app', branch: 'fix', commit: 'abc', dirtyFiles: 0, unpushed: 0, pushed: true },
    problem: null,
  }
  const target = (id: string, model: string) => ({
    id,
    name: id,
    plan: {
      match: { projectId: 'p', name: 'app', by: 'remote' as const },
      settings: { provider: 'codex', model, effort: 'high', access: 'edits' } as never,
      parent: '/',
    },
    useNamed: false,
    key: `${id}-key`,
    cloneId: `${id}-clone`,
  })
  await startTargets(invoke, {
    pack,
    from: start.from,
    targets: [target('mac', 'gpt-5.5'), target('vps', 'gpt-5.4')],
    note: 'see the log',
    attach: async (hostId) => [`${hostId}-file`],
  })
  const starts = invoke.mock.calls.filter(([, method]) => method === 'threads.continueHere')
  expect(starts.map(([hostId, , input]) => [hostId, input])).toEqual([
    [
      'mac',
      expect.objectContaining({ attachments: ['mac-file'], settings: expect.objectContaining({ model: 'gpt-5.5' }) }),
    ],
    [
      'vps',
      expect.objectContaining({ attachments: ['vps-file'], settings: expect.objectContaining({ model: 'gpt-5.4' }) }),
    ],
  ])
})

describe('a chat', () => {
  const pack = {
    title: 'Trip',
    running: false,
    prompt: 'go',
    settings: {} as never,
    queued: 0,
    repo: null,
    problem: 'no-remote' as const,
    chat: { files: false, threads: 0, routines: [] },
  }
  const settings = { provider: 'codex', model: 'gpt-5.5', access: 'auto' } as never

  it('starts as a chat with no repository step, and labels the original', async () => {
    const invoke = vi.fn(async (_host: string, method: string, ..._args: unknown[]) =>
      method === 'threads.continuationPackage'
        ? pack
        : method === 'threads.prepareChat'
          ? { settings }
          : { taskId: 'there' },
    )
    const read = await prepareTargets(invoke, { hostId: 'a', taskId: 't' }, ['b'], true)
    expect(read.pack.problem).toBeNull()
    const outcome = await startTargets(invoke, {
      pack: read.pack,
      from: start.from,
      targets: [
        { id: 'b', name: 'vps', plan: read.plans.b as TargetPlan, useNamed: false, key: 'key', cloneId: 'clone' },
      ],
      note: 'and the hotel',
    })
    expect(outcome).toEqual({ b: null })
    expect(invoke.mock.calls.map(([host, method]) => `${host}:${method}`)).toEqual([
      'a:threads.continuationPackage',
      'b:threads.prepareChat',
      'b:threads.continueChatHere',
      'a:threads.noteContinued',
    ])
    const sent = invoke.mock.calls[2]![2]
    expect(sent).toEqual({ key: 'key', from: start.from, prompt: 'go', note: 'and the hotel', settings })
  })

  it('takes a chat’s standing instructions along, and names a host that would drop them', async () => {
    const carried = { ...pack, problem: null, instructions: 'Be brief.' }
    const invoke = vi.fn(async (_host: string, _method: string, ..._args: unknown[]) => ({ taskId: 'there' }))
    const plan = { match: null, parent: '', settings }
    const targets = [
      { id: 'new', plan: { ...plan, instructions: true as const } },
      { id: 'old', plan },
    ]
    expect(losesInstructions(carried, targets).map((target) => target.id)).toEqual(['old'])
    expect(losesInstructions(pack, targets)).toEqual([])
    await startTargets(invoke, {
      pack: carried,
      from: start.from,
      targets: [{ ...targets[0]!, name: 'vps', useNamed: false, key: 'key', cloneId: 'clone' }],
      note: '',
    })
    expect(invoke.mock.calls[0]![2]).toMatchObject({ instructions: 'Be brief.' })
  })

  it('links both ends by the ids and names the hosts give themselves, not this device’s own', async () => {
    const invoke = vi.fn(async (_host: string, _method: string, ..._args: unknown[]) => ({ taskId: 'there' }))
    await startTargets(invoke, {
      pack: { ...pack, problem: null, host: { id: 'mac-id', name: 'Dewi’s Mac' } },
      from: { ...start.from, hostId: 'local', hostName: 'This host' },
      targets: [
        {
          id: 'saved-1',
          name: 'vps',
          plan: { match: null, parent: '', settings, host: { id: 'vps-id', name: 'studio' } },
          useNamed: false,
          key: 'key',
          cloneId: 'clone',
        },
      ],
      note: '',
    })
    expect(invoke.mock.calls).toEqual([
      [
        'saved-1',
        'threads.continueChatHere',
        expect.objectContaining({ from: expect.objectContaining({ hostId: 'mac-id', hostName: 'Dewi’s Mac' }) }),
      ],
      ['local', 'threads.noteContinued', 't', expect.objectContaining({ hostId: 'vps-id', host: 'studio' })],
    ])
  })

  it('says why a host cannot take it: chats off there, or a Ramu from before', async () => {
    const invoke = async (host: string, method: string) => {
      if (method === 'threads.continuationPackage') return pack
      if (host === 'old') throw new Error('Unknown method threads.prepareChat')
      if (host === 'away') throw new Error('offline')
      return { settings, blocked: 'chats-off' }
    }
    const { plans } = await prepareTargets(invoke, { hostId: 'a', taskId: 't' }, ['old', 'off', 'away'], true)
    expect(plans).toMatchObject({
      old: { blocked: 'too-old' },
      off: { blocked: 'chats-off' },
      away: { error: 'offline' },
    })
    expect(plans.away).not.toHaveProperty('blocked')
  })

  it('asks to update a host too old to send its chats, instead of naming a missing remote', async () => {
    const { chat: _chat, ...old } = pack
    const read = await prepareTargets(async () => old, { hostId: 'a', taskId: 't' }, ['b'], true)
    expect(read.pack.problem).toBe('update-host')
    // A thread with no remote reads as it always has.
    expect((await prepareTargets(async () => old, { hostId: 'a', taskId: 't' }, ['b'])).pack.problem).toBe('no-remote')
  })

  it('counts the threads still running first, and is quiet about what does not apply', () => {
    expect(chatStays(pack.chat)).toEqual([])
    const lines = chatStays({ files: true, threads: 2, routines: ['Brief', 'Digest'], app: 'Telegram' })
    expect(lines.map((line) => translate('en', line.text, line.values))).toEqual([
      '2 threads it started are still running. They keep running here and report to this project.',
      'Files in this project’s own folder stay here. Attach any the project needs there.',
      'Routines that report to this project stay here: Brief, Digest',
      'Messages from Telegram keep coming to this project. There it goes on as a project in Ramu.',
    ])
    for (const { text } of [...lines, ...chatStays({ ...pack.chat, threads: 1 })])
      expect(translate('id', text), text).not.toBe(translate('en', text))
    for (const text of Object.values(CHAT_BLOCKS)) expect(translate('id', text), text).not.toBe(text)
  })
})

const copy = (over: Partial<CheckpointCopy> = {}): CheckpointCopy => ({
  taskId: 't1',
  hostId: 'laptop-id',
  hostName: 'MacBook',
  title: 'Add dueDate',
  projectName: 'api',
  running: true,
  recordedAt: 2,
  checkpointAt: 1,
  branch: 'ramu/due-date',
  commit: 'a'.repeat(40),
  ...over,
})

it('offers Continue on each reachable host holding a checkpoint of a thread whose host is offline', () => {
  const offline = (hostId: string) => hostId === 'laptop-id'
  const held = [
    {
      host: 'server',
      copies: [copy(), copy({ taskId: 't2', running: false }), copy({ taskId: 't3', hostId: 'mini-id' })],
    },
    { host: 'mini', copies: [copy()] },
  ]
  expect(continuable(held, offline).map((entry) => [entry.copy.taskId, entry.hosts])).toEqual([
    ['t1', ['server', 'mini']],
    ['t2', ['server']],
  ])
  // Needs you lists only threads that were working when their host went away.
  expect(continuable(held, offline, { stuck: true }).map((entry) => entry.copy.taskId)).toEqual(['t1'])
  expect(continuable(held, offline, { taskId: 't2' }).map((entry) => entry.copy.taskId)).toEqual(['t2'])
  // Once one host continued it, no host offers it again.
  const continued = [...held, { host: 'vps', copies: [copy({ continuedAs: 'new' })] }]
  expect(continuable(continued, offline, { taskId: 't1' })).toEqual([])
})

it('briefs a continued thread with its conversation, where it starts and what was lost', () => {
  const at = Date.UTC(2026, 11, 5, 9, 30)
  const brief = checkpointBrief('Add dueDate to the API', {
    hostName: 'MacBook',
    checkpointAt: at,
    commit: 'abcdef1234',
    recordedAt: at + 10 * 60_000,
    running: true,
  })
  expect(brief).toMatch(/^Add dueDate to the API/)
  expect(brief).toContain('last checkpoint MacBook pushed, at 2026-12-05 09:30 UTC (commit abcdef1)')
  expect(brief).toContain('Work after that checkpoint is lost')
  expect(brief).toContain('its last step may be unfinished')
  const quiet = checkpointBrief('x', {
    hostName: 'MacBook',
    checkpointAt: at,
    commit: 'abc',
    recordedAt: at,
    running: false,
  })
  expect(quiet).toContain('Anything MacBook did after that checkpoint is lost.')
})
