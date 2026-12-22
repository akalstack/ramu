// Loaded into the service by many-threads.mjs with `--import`: answers GitHub's API from this process instead of the
// network, and records what the service did when the test asks for it with SIGUSR2 (the first starts a recording, the
// next writes it).
import { writeFileSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { isMainThread } from 'node:worker_threads'

const { open } = JSON.parse(process.env.LOAD_GITHUB ?? '{"open":[]}')
const calls = {}
const person = { login: 'load-person', avatar_url: '' }
const updated = '2026-01-01T00:00:00Z'

const rest = (pr) => ({
  id: pr.number,
  node_id: `PR_${pr.number}`,
  number: pr.number,
  title: `Change ${pr.number}`,
  body: '',
  html_url: `https://github.com/${pr.slug}/pull/${pr.number}`,
  state: 'open',
  draft: false,
  merged: false,
  mergeable: true,
  mergeable_state: 'blocked',
  updated_at: updated,
  user: person,
  base: { ref: 'main', sha: 'a'.repeat(40), repo: { full_name: pr.slug } },
  head: { ref: pr.branch, sha: 'b'.repeat(40), repo: { full_name: pr.slug } },
})
const listed = (pr) => ({
  id: `PR_${pr.number}`,
  number: pr.number,
  title: `Change ${pr.number}`,
  url: `https://github.com/${pr.slug}/pull/${pr.number}`,
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefName: pr.branch,
  headRefOid: 'b'.repeat(40),
  updatedAt: updated,
  isCrossRepository: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'BLOCKED',
  author: { login: person.login },
  repository: { nameWithOwner: pr.slug },
  commits: { nodes: [{ commit: { committedDate: updated, statusCheckRollup: { state: 'PENDING' } } }] },
})

function graphql(body) {
  const { query = '', variables = {} } = JSON.parse(body ?? '{}')
  const wanted = String(variables.open ?? variables.rows ?? '')
  const pull = {
    id: 'PR_1',
    body: '',
    author: { login: person.login },
    reviewRequests: { nodes: [] },
    reviewThreads: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
    reviews: { nodes: [] },
    comments: { nodes: [] },
    timelineItems: { nodes: [] },
    mergeQueueEntry: null,
    isMergeQueueEnabled: false,
  }
  const page = (nodes) => ({ nodes, issueCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null } })
  return {
    data: {
      viewer: { login: person.login },
      open: page(open.filter((pr) => wanted.includes(`repo:${pr.slug}`)).map(listed)),
      closed: page([]),
      review: page([]),
      rows: page([]),
      involved: page([]),
      search: page([]),
      nodes: [],
      ...(query.includes('repository(') ? { repository: { viewerPermission: 'WRITE', pullRequest: pull } } : {}),
    },
  }
}

const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  if (url.hostname !== 'api.github.com') {
    if (['localhost', '127.0.0.1'].includes(url.hostname)) return real(input, init)
    throw new Error(`The load test reaches no network: ${url.hostname}`)
  }
  const path = url.pathname
  const kind =
    path === '/graphql'
      ? 'graphql'
      : (/\/(check-runs|check-suites|status|pulls|reviews|runs|comments)(\/\d+)?$/.exec(path)?.[1] ?? 'other')
  calls[kind] = (calls[kind] ?? 0) + 1
  await new Promise((done) => setTimeout(done, 120))
  const one = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/.exec(path)
  const found = one && open.find((pr) => pr.slug === one[1] && pr.number === Number(one[2]))
  const head = url.searchParams.get('head')?.split(':').at(-1)
  const body =
    path === '/graphql'
      ? graphql(init?.body)
      : one
        ? found && rest(found)
        : path.endsWith('/pulls')
          ? open.filter((pr) => path.includes(pr.slug) && (!head || pr.branch === head)).map(rest)
          : path.endsWith('/check-runs')
            ? {
                total_count: 6,
                check_runs: Array.from({ length: 6 }, (_, id) => ({
                  id,
                  name: `check ${id}`,
                  status: 'in_progress',
                  conclusion: null,
                  started_at: updated,
                  html_url: `https://github.com/load/actions/runs/1/job/${id}`,
                  app: { slug: 'github-actions' },
                  check_suite: { id: 1 },
                })),
              }
            : path.endsWith('/status')
              ? { state: 'pending', statuses: [] }
              : path === '/user'
                ? person
                : []
  return new Response(JSON.stringify(body ?? { message: 'Not Found' }), {
    status: body ? 200 : 404,
    headers: { 'content-type': 'application/json', etag: `"${path}"` },
  })
}

if (isMainThread && process.env.LOAD_READING) {
  const delay = monitorEventLoopDelay({ resolution: 10 })
  let session = null
  let began = null
  let pauses = []
  let expected = 0
  // Each turn of this timer that comes late is one pause, which the histogram alone cannot count.
  setInterval(() => {
    const now = performance.now()
    if (began && now - expected > 50) pauses.push(Math.round(now - expected))
    expected = now + 25
  }, 25).unref()
  process.on('SIGUSR2', async () => {
    if (!began) {
      if (process.env.LOAD_PROFILE) {
        session = new Session()
        session.connect()
        await session.post('Profiler.enable')
        await session.post('Profiler.setSamplingInterval', { interval: 500 })
        await session.post('Profiler.start')
      }
      for (const name of Object.keys(calls)) delete calls[name]
      pauses = []
      delay.enable()
      delay.reset()
      began = { at: performance.now(), cpu: process.cpuUsage(), loop: performance.eventLoopUtilization() }
      return
    }
    const cpu = process.cpuUsage(began.cpu)
    const reading = {
      seconds: (performance.now() - began.at) / 1000,
      cpuSeconds: (cpu.user + cpu.system) / 1e6,
      busy: performance.eventLoopUtilization(began.loop).utilization,
      pauses,
      github: { ...calls },
    }
    began = null
    if (session) {
      const { profile } = await session.post('Profiler.stop')
      writeFileSync(`${process.env.LOAD_READING}.${reading.seconds.toFixed(0)}.cpuprofile`, JSON.stringify(profile))
      session.disconnect()
      session = null
    }
    writeFileSync(process.env.LOAD_READING, JSON.stringify(reading))
  })
}
