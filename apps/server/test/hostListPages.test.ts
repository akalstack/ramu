// Load more on GitLab, Bitbucket and Azure DevOps: each host's own paging under the shared cursor, against fake hosts
// that answer as the real APIs do, with runs of equal timestamps longer than a page.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { ListCursor, ListState } from '@ramu/shared/listPages'
import type { PullRequestList, PullRequestSummary } from '@ramu/shared/types'
import * as gitlab from '../src/workspace/forge/gitlab'
import * as bitbucket from '../src/workspace/forge/bitbucket'
import * as azure from '../src/workspace/forge/azure'

const dirs: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function checkout(remote: string) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-list-pages-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir })
  return dir
}

interface Row {
  number: number
  at: number
  state: 'open' | 'merged' | 'closed'
}

const BASE = Date.UTC(2026, 10, 1)

/** `count` rows of `state`; those from `from` to `to` (more than a page) share one time. */
const rowsOf = (count: number, state: Row['state'], from: number, to: number, first = 1): Row[] =>
  Array.from({ length: count }, (_, index) => ({
    number: first + index,
    at: index >= from && index < to ? BASE + from * 1_000 : BASE + index * 1_000,
    state,
  }))

const newestFirst = (rows: Row[]) => [...rows].sort((x, y) => y.at - x.at || y.number - x.number)

type Adapter = {
  listPullRequests(cwd: string, options: { includeClosed: boolean }): Promise<PullRequestList>
  pullRequestPage(
    cwd: string,
    cursor: ListCursor,
  ): Promise<{ pullRequests: PullRequestSummary[]; cursor: ListCursor | null }>
}

/** Every number the first page and Load more reach, in order. */
async function readAll(adapter: Adapter, cwd: string, state: ListState, between?: (page: number) => void) {
  const first = await adapter.listPullRequests(cwd, { includeClosed: state === 'closed' })
  const numbers = first.pullRequests.filter((pr) => (pr.state === 'open') === (state === 'open')).map((pr) => pr.number)
  let cursor = first.more?.[state] ?? null
  for (let page = 1; cursor; page++) {
    if (page > 50) throw new Error('Load more never ended')
    between?.(page)
    const next = await adapter.pullRequestPage(cwd, cursor)
    numbers.push(...next.pullRequests.map((pr) => pr.number))
    cursor = next.cursor
  }
  return numbers
}

const json = (body: unknown) => new Response(JSON.stringify(body))

function fakeGitlab(rows: () => Row[]) {
  const asked: string[] = []
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const parsed = new URL(url)
      if (parsed.pathname === '/api/v4/user') return json({ id: 1, username: 'ana' })
      if (parsed.pathname !== '/api/v4/projects/a%2Fb/merge_requests') return new Response('', { status: 404 })
      asked.push(parsed.search)
      const params = parsed.searchParams
      const state = params.get('state')
      const before = params.get('updated_before')
      const perPage = Number(params.get('per_page'))
      const page = Number(params.get('page') ?? 1)
      const matching = newestFirst(rows()).filter(
        (row) =>
          (state === 'all' ||
            (state === 'opened' && row.state === 'open') ||
            (state !== 'opened' && row.state === state)) &&
          (!before || row.at <= Date.parse(before)),
      )
      return json(
        matching.slice((page - 1) * perPage, page * perPage).map((row) => ({
          iid: row.number,
          title: `MR ${row.number}`,
          web_url: `https://gitlab.com/a/b/-/merge_requests/${row.number}`,
          state: row.state === 'open' ? 'opened' : row.state,
          target_branch: 'main',
          source_branch: `b${row.number}`,
          author: { id: 2, username: 'bo' },
          updated_at: new Date(row.at).toISOString(),
        })),
      )
    }),
  )
  return asked
}

it('GitLab: reaches every open merge request past the first 50 once, across equal timestamps', async () => {
  const cwd = checkout('git@gitlab.com:a/b.git')
  const rows = rowsOf(140, 'open', 20, 95)
  const asked = fakeGitlab(() => rows)
  const numbers = await readAll(gitlab as Adapter, cwd, 'open')
  expect(numbers).toHaveLength(140)
  expect(new Set(numbers).size).toBe(140)
  // A page whose boundary moved asks afresh from it; one whose rows all sat on it asks for the next page.
  expect(asked.some((query) => query.includes('updated_before=') && query.includes('page=1'))).toBe(true)
  expect(asked.some((query) => query.includes('page=2'))).toBe(true)
})

it('GitLab: neither repeats nor skips when a merge request changes between pages', async () => {
  const cwd = checkout('git@gitlab.com:a/b.git')
  let rows = rowsOf(110, 'open', 200, 200)
  fakeGitlab(() => rows)
  const numbers = await readAll(gitlab as Adapter, cwd, 'open', (page) => {
    if (page === 1) rows = rows.map((row) => (row.number === 5 ? { ...row, at: BASE + 10_000_000 } : row))
  })
  // Number 5 changed after the first page: it shows on the next refresh, at the top, and nothing else moves.
  expect(numbers.filter((number) => number !== 5)).toHaveLength(109)
  expect(new Set(numbers).size).toBe(numbers.length)
})

it('GitLab: pages the merged and closed list across both states', async () => {
  const cwd = checkout('git@gitlab.com:a/b.git')
  const rows = [...rowsOf(40, 'merged', 0, 0, 1), ...rowsOf(40, 'closed', 10, 50, 100), ...rowsOf(5, 'open', 0, 0, 500)]
  fakeGitlab(() => rows)
  const numbers = await readAll(gitlab as Adapter, cwd, 'closed')
  expect(numbers).toHaveLength(80)
  expect(new Set(numbers).size).toBe(80)
})

function fakeBitbucket(rows: () => Row[]) {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const parsed = new URL(url)
      if (parsed.pathname === '/2.0/user') return json({ uuid: '{ana}', nickname: 'ana' })
      if (parsed.pathname !== '/2.0/repositories/acme/app/pullrequests') return new Response('', { status: 404 })
      const params = parsed.searchParams
      const states = params.getAll('state')
      const bound = /updated_on < (\S+)/.exec(params.get('q') ?? '')?.[1]
      const size = Number(params.get('pagelen'))
      const page = Number(params.get('page') ?? 1)
      const matching = newestFirst(rows()).filter(
        (row) =>
          states.includes(row.state === 'closed' ? 'DECLINED' : row.state.toUpperCase()) &&
          (!bound || row.at < Date.parse(bound)),
      )
      const values = matching.slice((page - 1) * size, page * size).map((row) => ({
        id: row.number,
        title: `PR ${row.number}`,
        state: row.state === 'closed' ? 'DECLINED' : row.state.toUpperCase(),
        source: { branch: { name: `b${row.number}` }, repository: { full_name: 'acme/app' } },
        destination: { branch: { name: 'main' }, repository: { full_name: 'acme/app' } },
        links: { html: { href: `https://bitbucket.org/acme/app/pull-requests/${row.number}` } },
        author: { uuid: '{bo}', nickname: 'bo' },
        // Bitbucket keeps microseconds, finer than the cursor's milliseconds.
        updated_on: new Date(row.at).toISOString().replace('Z', '456+00:00'),
      }))
      return json({ values, ...(page * size < matching.length ? { next: `${url}&page=${page + 1}` } : {}) })
    }),
  )
}

it('Bitbucket: reaches every open pull request past the first 50 once, across equal timestamps', async () => {
  const cwd = checkout('git@bitbucket.org:acme/app.git')
  const rows = rowsOf(125, 'open', 30, 110)
  fakeBitbucket(() => rows)
  const numbers = await readAll(bitbucket as Adapter, cwd, 'open')
  expect(numbers).toHaveLength(125)
  expect(new Set(numbers).size).toBe(125)
})

it('Bitbucket: pages the merged and declined list', async () => {
  const cwd = checkout('git@bitbucket.org:acme/app.git')
  const rows = [...rowsOf(50, 'merged', 0, 0, 1), ...rowsOf(30, 'closed', 0, 30, 100), ...rowsOf(3, 'open', 0, 0, 900)]
  fakeBitbucket(() => rows)
  const numbers = await readAll(bitbucket as Adapter, cwd, 'closed')
  expect(numbers).toHaveLength(80)
  expect(new Set(numbers).size).toBe(80)
})

function fakeAzure(rows: () => Row[]) {
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const parsed = new URL(url)
      if (!parsed.pathname.endsWith('/_apis/git/repositories/site/pullrequests'))
        return new Response('', { status: 404 })
      const status = parsed.searchParams.get('searchCriteria.status')
      const top = Number(parsed.searchParams.get('$top'))
      const skip = Number(parsed.searchParams.get('$skip') ?? 0)
      // Azure DevOps lists newest created first: here, the highest number.
      const matching = rows()
        .filter((row) =>
          status === 'active' ? row.state === 'open' : status === 'completed' && row.state === 'merged',
        )
        .sort((x, y) => y.number - x.number)
      return json({
        value: matching.slice(skip, skip + top).map((row) => ({
          pullRequestId: row.number,
          title: `PR ${row.number}`,
          status: row.state === 'open' ? 'active' : 'completed',
          sourceRefName: `refs/heads/b${row.number}`,
          targetRefName: 'refs/heads/main',
          createdBy: { id: 'u-bo', displayName: 'Bo' },
          creationDate: new Date(row.at).toISOString(),
        })),
      })
    }),
  )
}

it('Azure DevOps: reaches every active pull request past the first 50 by offset', async () => {
  const cwd = checkout('https://dev.azure.com/acme/Web%20App/_git/site')
  const rows = rowsOf(130, 'open', 0, 130)
  fakeAzure(() => rows)
  const numbers = await readAll(azure as Adapter, cwd, 'open')
  expect(numbers).toHaveLength(130)
  expect(new Set(numbers).size).toBe(130)
})

it('Azure DevOps: says its closed list shows only the first ones instead of offering more', async () => {
  const cwd = checkout('https://dev.azure.com/acme/Web%20App/_git/site')
  const rows = rowsOf(45, 'merged', 0, 0)
  fakeAzure(() => rows)
  const first = await azure.listPullRequests(cwd, { includeClosed: true })
  expect(first.more?.closed).toBeUndefined()
  expect(first.capped).toEqual({ closed: 20 })
})
