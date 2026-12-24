import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ForgeError, githubGraphql, githubRest, issueDetails } from '../src/workspace/forge/github'

let dir: string, repo: string, marker: string
let path: string | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-gh-token-'))
  marker = join(dir, 'gh-api-ran')
  // A signed-in `gh`: `auth token` answers, and any other call leaves a mark and answers as `gh api` would.
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh\nif [ "$1" = auth ]; then echo token-from-gh; exit 0; fi\ntouch "${marker}"\necho '{"data":{"via":"gh"},"via":"gh"}'\n`,
  )
  chmodSync(join(bin, 'gh'), 0o755)
  path = process.env.PATH
  process.env.PATH = `${bin}:${path ?? ''}`
  repo = join(dir, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/example/app.git'], { cwd: repo })
})
afterEach(() => {
  vi.unstubAllGlobals()
  process.env.PATH = path
  rmSync(dir, { recursive: true, force: true })
})

it('calls GitHub over HTTP with the gh sign-in’s token instead of starting gh for every call', async () => {
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    expect((init.headers as Record<string, string>).Authorization).toContain('token-from-gh')
    return new Response(JSON.stringify({ via: 'http', data: { via: 'http' } }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetcher)
  expect(await githubRest(repo, 'GET', '/repos/example/app/pulls/7')).toEqual({ via: 'http', data: { via: 'http' } })
  expect(await githubGraphql(repo, 'mutation { resolveReviewThread }', {})).toEqual({ via: 'http' })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(existsSync(marker)).toBe(false)
})

it('reads a GraphQL error as the answer, without asking gh again', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: 'Could not resolve to a node' }] }))),
  )
  await expect(githubGraphql(repo, 'query { node }', {})).rejects.toThrow(ForgeError)
  expect(existsSync(marker)).toBe(false)
})

it('asks gh when GitHub refuses the token, so its sign-in and messages stay what the person sees', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"message":"Bad credentials"}', { status: 401 })),
  )
  expect(await githubRest(repo, 'GET', '/repos/example/app')).toMatchObject({ via: 'gh' })
  expect(existsSync(marker)).toBe(true)
})

it('never sends a write again through gh after it got no answer, since it may have gone through', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('fetch failed')
    }),
  )
  await expect(githubGraphql(repo, 'mutation { addComment }', {})).rejects.toThrow('fetch failed')
  expect(existsSync(marker)).toBe(false)
  // A read that got no answer is asked through gh.
  expect(await githubRest(repo, 'GET', '/repos/example/app')).toMatchObject({ via: 'gh' })
})

it('reads an issue over HTTP, its comments included, without starting gh', async () => {
  const fetcher = vi.fn(async (url: string) =>
    Response.json(
      url.includes('/comments')
        ? [{ user: { login: 'ana' }, body: 'Same here' }]
        : { number: 12, title: 'Crash', html_url: 'https://github.com/example/app/issues/12', body: 'It crashes' },
    ),
  )
  vi.stubGlobal('fetch', fetcher)
  const issue = await issueDetails(repo, 12)
  expect(issue).toMatchObject({ title: 'Crash', url: 'https://github.com/example/app/issues/12' })
  expect(issue.prompt).toContain('It crashes')
  expect(existsSync(marker)).toBe(false)
})
