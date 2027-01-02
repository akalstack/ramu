import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { githubAvailability, githubRest } from '../src/workspace/forge/github'

let dir: string, calls: string
let path: string | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-gh-server-'))
  calls = join(dir, 'calls')
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  // Signed in to github.com and one Enterprise server; every `gh api` call notes the server it was told to ask.
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh
if [ "$1" = auth ]; then
  case "$4" in github.com|ghe.example.com) echo token; exit 0;; esac
  echo "no oauth token found for $4" >&2; exit 1
fi
echo "\${GH_HOST:-github.com} $*" >> "${calls}"
echo '{}'
`,
  )
  chmodSync(join(bin, 'gh'), 0o755)
  path = process.env.PATH
  process.env.PATH = `${bin}:${path ?? ''}`
  // The direct call gets no answer, so a read goes on through `gh`.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('fetch failed')
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  process.env.PATH = path
  rmSync(dir, { recursive: true, force: true })
})
function checkout(remote: string) {
  const repo = mkdtempSync(join(dir, 'repo-'))
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: repo })
  return repo
}

it('never asks github.com about a checkout on a server it has no sign-in for', async () => {
  for (const remote of ['git@git.example.com:acme/app.git', 'git@bitbucket.org:acme/app.git']) {
    const repo = checkout(remote)
    expect(await githubAvailability(repo)).toBe('not-github')
    await expect(githubRest(repo, 'POST', '/repos/acme/app/hooks', {})).rejects.toThrow('no GitHub sign-in')
  }
  expect(fetch).not.toHaveBeenCalled()
  expect(existsSync(calls)).toBe(false)
})

it('asks a GitHub Enterprise server itself, and github.com for its own checkouts', async () => {
  const enterprise = checkout('git@ghe.example.com:acme/app.git')
  expect(await githubAvailability(enterprise)).toBe('ready')
  await githubRest(enterprise, 'GET', '/repos/acme/app')
  await githubRest(checkout('git@github.com:acme/app.git'), 'GET', '/repos/acme/app')
  expect(
    readFileSync(calls, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split(' ')[0]),
  ).toEqual(['ghe.example.com', 'github.com'])
})
