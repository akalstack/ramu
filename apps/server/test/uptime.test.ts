import type { MessageOrigin } from '@ramu/shared/types'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { checkedUrl, liveProbe, UPTIME_INTERVAL, UptimeWatches, type ProbeAnswer } from '../src/workspace/deploy/uptime'

function setup(
  options: {
    healthPath?: string | null
    offline?: () => boolean
    address?: string | null
    productionAddress?: () => Promise<string | null>
  } = {},
) {
  const state = new Map<string, unknown>()
  const answers: ProbeAnswer[] = []
  const probe = vi.fn(async (_url: string) => answers.shift() ?? { status: 200, ms: 120, failure: null })
  const startIncident = vi.fn(async (_input: { projectId: string; title: string; brief: string; subject: string }) => ({
    taskId: 't-incident',
    sessionId: 's-incident',
  }))
  const incidentOpened = vi.fn()
  const incidentClosed = vi.fn()
  const send = vi.fn(async (_session: string | null, _text: string, _from: MessageOrigin, commit?: () => void) => {
    commit?.()
    return true
  })
  const watches = new UptimeWatches(
    {
      getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
      setState: (key, value) => void state.set(key, value),
      projectIds: () => ['p1'],
      healthPath: () => options.healthPath ?? null,
      startIncident,
      incidentOpened,
      incidentClosed,
      online: async () => !options.offline?.(),
      ...(options.productionAddress ? { productionAddress: options.productionAddress } : {}),
    },
    { send },
    probe,
  )
  if (options.address !== null) watches.setAddress('p1', options.address ?? 'https://shop.example')
  let now = Date.UTC(2026, 10, 7, 10)
  const step = (minutes = 5) => watches.tick((now += minutes * 60_000))
  return { watches, answers, probe, startIncident, incidentOpened, incidentClosed, send, step, state }
}

const down: ProbeAnswer = { status: 502, ms: 340, failure: null }

describe('uptime watch', () => {
  it('watches the production address the Git host recorded until the person saves another', async () => {
    const found = vi.fn(async () => 'https://shop.vercel.app')
    const { watches, probe, step } = setup({ address: null, productionAddress: found })
    await step()
    expect(watches.status('p1')).toMatchObject({ address: 'https://shop.vercel.app', source: 'git-host' })
    expect(probe).toHaveBeenCalledWith('https://shop.vercel.app/')
    // The Git host is asked again only after a while, not on every check.
    await step()
    expect(found).toHaveBeenCalledTimes(1)
    watches.setAddress('p1', 'https://shop.example')
    expect(watches.status('p1')).toMatchObject({ address: 'https://shop.example', source: 'saved' })
  })

  it('takes a deploy’s address and asks it at once, keeping one the person saved', async () => {
    const fresh = setup({ address: null, healthPath: '/api/health' })
    expect(await fresh.watches.deployed('p1', 'https://shop.fly.dev')).toEqual({
      address: 'https://shop.fly.dev',
      answers: true,
      status: 200,
    })
    expect(fresh.probe).toHaveBeenCalledWith('https://shop.fly.dev/api/health')
    expect(fresh.watches.status('p1').address).toBe('https://shop.fly.dev')

    const saved = setup()
    saved.answers.push(down)
    expect(await saved.watches.deployed('p1', 'https://shop.fly.dev')).toEqual({
      address: 'https://shop.example',
      answers: false,
      status: 502,
    })
  })

  it('checks the health path on the live address the person saved', async () => {
    const { watches, probe, step } = setup({ healthPath: '/api/health' })
    await step()
    expect(probe).toHaveBeenCalledWith('https://shop.example/api/health')
    expect(watches.status('p1')).toMatchObject({
      enabled: true,
      address: 'https://shop.example',
      url: 'https://shop.example/api/health',
      last: { result: 'up', status: 200 },
    })
    // Within five minutes nothing is checked again.
    await step(1)
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('checks nothing until an address is saved, starts over at a new one, and never checks another origin', async () => {
    const { probe, step, watches, answers } = setup({ address: null })
    await step()
    expect(probe).not.toHaveBeenCalled()
    watches.setAddress('p1', 'https://old.example')
    answers.push(down)
    await step()
    expect(watches.setAddress('p1', 'https://new.example')).toMatchObject({
      address: 'https://new.example',
      last: null,
    })
    await step()
    expect(probe).toHaveBeenLastCalledWith('https://new.example/')
    expect(checkedUrl('https://shop.example', '//evil.example/x')).toBe('https://shop.example/')
  })

  it('opens one incident after two failed checks: a thread on the project’s down subject, then Needs you and a notice', async () => {
    const { answers, startIncident, incidentOpened, step, watches } = setup()
    answers.push(down, down, down)
    await step()
    expect(startIncident).not.toHaveBeenCalled()
    await step()
    expect(startIncident).toHaveBeenCalledTimes(1)
    const input = startIncident.mock.calls[0]![0]
    expect(input).toMatchObject({ projectId: 'p1', title: 'Down: shop.example', subject: 'down:p1' })
    expect(input.brief).toContain('HTTP 502 after 340 ms')
    expect(input.brief).toContain('platform’s MCP tools')
    expect(input.brief).toContain('roll back')
    expect(incidentOpened).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p1',
        taskId: 't-incident',
        sessionId: 's-incident',
        title: 'Down: shop.example',
        body: 'HTTP 502 after 340 ms',
      }),
    )
    // A third failure does not open a second incident.
    await step()
    expect(startIncident).toHaveBeenCalledTimes(1)
    expect(incidentOpened).toHaveBeenCalledTimes(1)
    expect(watches.status('p1').incident).toMatchObject({ taskId: 't-incident', fixAskedAt: null })
  })

  it('gives every incident of a project the same subject, so a repeat failure can continue its thread', async () => {
    const { answers, startIncident, step } = setup()
    answers.push(down, down, { status: 200, ms: 50, failure: null }, down, down)
    for (let i = 0; i < 5; i++) await step()
    expect(startIncident).toHaveBeenCalledTimes(2)
    expect(startIncident.mock.calls.map(([input]) => input.subject)).toEqual(['down:p1', 'down:p1'])
  })

  it('asks the incident thread to fix the app once, through its queue', async () => {
    const { answers, send, step, watches } = setup()
    answers.push(down, down)
    await step()
    await step()
    await expect(watches.fix('p1')).resolves.toMatchObject({ incident: { fixAskedAt: expect.any(Number) } })
    await watches.fix('p1')
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]?.[0]).toBe('s-incident')
    expect(send.mock.calls[0]?.[1]).toContain('roll back')
  })

  it('refuses Fix it while nothing is down', async () => {
    const { watches } = setup()
    await expect(watches.fix('p1')).rejects.toThrow('no open incident')
  })

  it('closes the incident with a recap in the same thread and clears Needs you when the address answers again', async () => {
    const { answers, send, step, watches, incidentClosed } = setup()
    answers.push(down, down)
    await step()
    await step()
    expect(incidentClosed).not.toHaveBeenCalled()
    await step()
    expect(incidentClosed).toHaveBeenCalledWith('p1')
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0]?.[0]).toBe('s-incident')
    expect(send.mock.calls[0]?.[1]).toContain('answers again')
    expect(send.mock.calls[0]?.[2]).toEqual({
      kind: 'ramu',
      title: '{0} answers again',
      values: { '0': 'https://shop.example/' },
    })
    expect(watches.status('p1')).toMatchObject({ incident: null, downSince: null, last: { result: 'up' } })
  })

  it('reports a sleep between checks as unknown, and does not count failures across it', async () => {
    const { answers, startIncident, step, watches } = setup()
    answers.push(down, down)
    await step()
    await step(120)
    expect(startIncident).not.toHaveBeenCalled()
    const gap = watches.status('p1').gap
    expect(gap && gap.to - gap.from).toBe(120 * 60_000)
  })

  it('counts a check as unknown when this host is offline', async () => {
    const { answers, startIncident, step, watches } = setup({ offline: () => true })
    answers.push({ status: null, ms: 10, failure: 'unreachable' }, { status: null, ms: 10, failure: 'unreachable' })
    await step()
    await step()
    expect(startIncident).not.toHaveBeenCalled()
    expect(watches.status('p1').last?.result).toBe('unknown')
  })

  it('stops checking when turned off, and forgets an open incident and its Needs you item', async () => {
    const { answers, probe, step, watches, incidentClosed } = setup()
    answers.push(down, down)
    await step()
    await step()
    watches.noteDeploy('p1', 42)
    expect(watches.setEnabled('p1', false)).toMatchObject({
      enabled: false,
      incident: null,
      last: null,
      deployedAt: 42,
    })
    expect(incidentClosed).toHaveBeenCalledWith('p1')
    const calls = probe.mock.calls.length
    await step(UPTIME_INTERVAL / 60_000)
    expect(probe).toHaveBeenCalledTimes(calls)
  })
})

describe('live probe', () => {
  it('follows redirects on the same host only, and counts one elsewhere as an answer', async () => {
    const seen: string[] = []
    const server = createServer((request, response) => {
      seen.push(request.url ?? '')
      const port = (server.address() as AddressInfo).port
      if (request.url === '/') response.writeHead(301, { Location: '/home' }).end()
      else if (request.url === '/home') response.writeHead(302, { Location: `http://localhost:${port}/away` }).end()
      else response.writeHead(200).end('ok')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const answer = await liveProbe(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
      expect(answer).toMatchObject({ status: 302, failure: null })
      expect(seen).toEqual(['/', '/home'])
    } finally {
      server.close()
    }
  })
})

it('watches an app published from this computer at its lasting address, and nothing while it has none', async () => {
  const probe = vi.fn(async (_url: string) => ({ status: 200, ms: 50, failure: null }))
  let address: string | null = null
  const watches = new UptimeWatches(
    {
      getState: () => ({}) as never,
      setState: () => {},
      projectIds: () => ['p1'],
      healthPath: () => '/health',
      startIncident: vi.fn(),
      incidentOpened: vi.fn(),
      incidentClosed: vi.fn(),
      localAddress: () => address,
      online: async () => true,
    },
    { send: vi.fn() },
    probe,
  )
  await watches.tick(Date.UTC(2026, 10, 8, 10))
  expect(probe).not.toHaveBeenCalled()
  address = 'https://demo.example.com'
  await watches.tick(Date.UTC(2026, 10, 8, 11))
  expect(probe).toHaveBeenCalledWith('https://demo.example.com/health')
})

it('looks at every site while one of them is slow to answer', async () => {
  const state = new Map<string, unknown>()
  const asked: string[] = []
  let answerSlow: (answer: ProbeAnswer) => void = () => {}
  const probe = vi.fn((url: string) => {
    asked.push(url)
    if (url.startsWith('https://slow')) return new Promise<ProbeAnswer>((resolve) => (answerSlow = resolve))
    return Promise.resolve({ status: 200, ms: 40, failure: null })
  })
  const watches = new UptimeWatches(
    {
      getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
      setState: (key, value) => void state.set(key, value),
      projectIds: () => ['slow', 'a', 'b'],
      healthPath: () => null,
      startIncident: vi.fn(),
      incidentOpened: vi.fn(),
      incidentClosed: vi.fn(),
      online: async () => true,
    },
    { send: vi.fn() },
    probe,
  )
  for (const id of ['slow', 'a', 'b']) watches.setAddress(id, `https://${id}.example`)
  const tick = watches.tick(Date.UTC(2026, 10, 8, 10))
  await vi.waitFor(() => expect(asked).toHaveLength(3))
  answerSlow({ status: 200, ms: 9000, failure: null })
  await tick
  expect(asked).toEqual(['https://slow.example/', 'https://a.example/', 'https://b.example/'])
})
