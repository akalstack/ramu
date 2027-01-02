// Loaded into the capture service with `--import`: moves its clock to the story's time, answers GitHub's API from this
// process, and puts the scripted agent in place of the test agent. The app's own code runs unchanged.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import files from 'node:fs/promises'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { cues } from './cues.mjs'
import { OWNER, PERSON, THREADS } from './story.mjs'

let shift = Number(process.env.SHOWCASE_SHIFT)
const RealDate = Date
// `skip:240` lets four minutes pass at once, so a thread worked for minutes and the pictures take seconds.
let skipped = 0
setInterval(() => {
  const skips = cues().filter((cue) => cue.startsWith('skip:'))
  for (const skip of skips.slice(skipped)) shift += Number(skip.slice(5)) * 1000
  skipped = skips.length
}, 40).unref()
globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + shift]))
  }
  static now() {
    return RealDate.now() + shift
  }
}

// The pictures must neither depend on how busy or full this computer is, nor say so.
os.loadavg = () => [1, 1, 1]
const gb = 1_000_000_000
files.statfs = async () => ({ bsize: 1, frsize: 1, blocks: 1000 * gb, bfree: 600 * gb, bavail: 600 * gb })
syncBuiltinESMExports()

const agent = new URL('./agent.mjs', import.meta.url).href
// Passwords stay in this process: the run must never read or write the person's own keychain.
const keyring = `data:text/javascript,${encodeURIComponent(
  'const held = new Map(); export class AsyncEntry { constructor(...of) { this.key = JSON.stringify(of) } async setPassword(value) { held.set(this.key, value) } async getPassword() { return held.get(this.key) ?? null } async deletePassword() { return held.delete(this.key) } }',
)}`
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@napi-rs/keyring') return { url: keyring, shortCircuit: true }
    const found = next(specifier, context)
    return /\/fakeAgent-[\w-]+\.js$/.test(found.url) && !context.parentURL?.startsWith(agent)
      ? { ...found, url: `${agent}?from=${encodeURIComponent(found.url)}`, shortCircuit: true }
      : found
  },
  load(url, context, next) {
    const loaded = next(url, context)
    // The test models carry "(test)" or "fake" in their names; the pictures show the agents' own.
    if (!url.startsWith('file:') || !loaded.source || !/\.js$/.test(url)) return loaded
    const source = String(loaded.source)
    return source.includes(' (test)')
      ? {
          ...loaded,
          source: source
            .replaceAll('Claude (test)', 'Claude')
            .replaceAll('fake-claude', 'Claude')
            .replaceAll(' (test)`', '`')
            .replaceAll('Codex (test)', 'Codex')
            .replaceAll('fake-codex', 'Codex'),
        }
      : loaded
  },
})

/** Pull requests merged from the app, by their number. */
const merged = new Set()
const person = { login: PERSON.login, avatar_url: '' }
const CHECKS = ['Build and test', 'Lint', 'Types']
const stamp = () => new Date().toISOString()
/** A pull request exists once its branch was pushed to the made-up GitHub (a bare repository in the run's folder). */
function pulls() {
  const pushed = readFileSync(process.env.SHOWCASE_PUSHED, 'utf8')
  return Object.values(THREADS).flatMap((thread) => {
    const head = new RegExp(`^${thread.branch} (\\w+)$`, 'm').exec(pushed)?.[1]
    return head
      ? [
          {
            ...thread.pull,
            slug: `${OWNER}/${thread.repository}`,
            branch: thread.branch,
            head,
            passed: cues().includes(`checks:${thread.pull.number}`),
            merged: merged.has(thread.pull.number),
          },
        ]
      : []
  })
}
const totals = (pr) => {
  const all = changed(pr)
  const sum = (key) => all.reduce((total, file) => total + file[key], 0)
  return {
    additions: sum('additions'),
    deletions: sum('deletions'),
    changed_files: all.length,
    changedFiles: all.length,
  }
}
const rest = (pr) => ({
  id: pr.number,
  node_id: `PR_${pr.number}`,
  number: pr.number,
  title: pr.title,
  body: pr.body,
  html_url: `https://github.com/${pr.slug}/pull/${pr.number}`,
  state: pr.merged ? 'closed' : 'open',
  draft: false,
  merged: pr.merged,
  merged_at: pr.merged ? stamp() : null,
  merged_by: pr.merged ? person : null,
  mergeable: true,
  mergeable_state: pr.passed ? 'clean' : 'blocked',
  created_at: stamp(),
  updated_at: stamp(),
  user: person,
  ...totals(pr),
  base: { ref: 'main', sha: 'a'.repeat(40), repo: { full_name: pr.slug } },
  head: { ref: pr.branch, sha: pr.head, repo: { full_name: pr.slug } },
})
const listed = (pr) => ({
  id: `PR_${pr.number}`,
  number: pr.number,
  title: pr.title,
  url: `https://github.com/${pr.slug}/pull/${pr.number}`,
  state: pr.merged ? 'MERGED' : 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  headRefName: pr.branch,
  headRefOid: pr.head,
  createdAt: stamp(),
  updatedAt: stamp(),
  isCrossRepository: false,
  ...totals(pr),
  mergeable: 'MERGEABLE',
  mergeStateStatus: pr.passed ? 'CLEAN' : 'BLOCKED',
  author: person,
  labels: { nodes: [] },
  reviewDecision: null,
  repository: { nameWithOwner: pr.slug, url: `https://github.com/${pr.slug}` },
  commits: {
    nodes: [{ commit: { committedDate: stamp(), statusCheckRollup: { state: pr.passed ? 'SUCCESS' : 'PENDING' } } }],
  },
})
const run = (pr) => (name, id) => ({
  id: pr.number * 10 + id,
  name,
  status: pr.passed ? 'completed' : 'in_progress',
  conclusion: pr.passed ? 'success' : null,
  started_at: stamp(),
  completed_at: pr.passed ? stamp() : null,
  html_url: `https://github.com/${pr.slug}/actions/runs/1/job/${id}`,
  app: { slug: 'github-actions' },
  check_suite: { id: 1 },
})

function graphql(body) {
  const { query = '', variables = {} } = JSON.parse(body ?? '{}')
  if (query.includes('mergePullRequest(')) merged.add(Number(variables.id.replace('PR_', '')))
  const wanted = JSON.stringify(variables)
  const page = (nodes) => ({ nodes, issueCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null } })
  const asked = pulls().find((pr) => pr.number === variables.number)
  // Every list the query asks for is there, empty unless the story fills it.
  const lists = Object.fromEntries(
    [...query.matchAll(/(\w+)(?:: \w+)?\((?:first|last)/g)].map(([, name]) => [name, page([])]),
  )
  const pull = asked && {
    ...lists,
    ...listed(asked),
    body: asked.body,
    mergeQueueEntry: null,
    isMergeQueueEnabled: false,
  }
  const repository = {
    ...lists,
    viewerPermission: 'ADMIN',
    squashMergeAllowed: true,
    mergeCommitAllowed: true,
    rebaseMergeAllowed: true,
    deleteBranchOnMerge: true,
    pullRequest: pull ?? null,
  }
  const found = pulls().filter((pr) => !/repo:/.test(wanted) || wanted.includes(`repo:${pr.slug}`))
  return {
    data: {
      viewer: person,
      open: page(found.filter((pr) => !pr.merged).map(listed)),
      closed: page(found.filter((pr) => pr.merged).map(listed)),
      review: page([]),
      rows: page([]),
      involved: page([]),
      search: page([]),
      nodes: [],
      ...(query.includes('repository(') ? { repository } : {}),
    },
  }
}

/** A pull request's files, as Git itself compares its branch. */
function changed(pr) {
  const git = (...args) =>
    execFileSync('git', ['-C', `${process.env.SHOWCASE_GITHUB}/${pr.slug}.git`, ...args], { encoding: 'utf8' }).trim()
  const range = `main...${pr.branch}`
  return git('diff', '--numstat', range)
    .split('\n')
    .map((line) => {
      const [additions, deletions, filename] = line.split('\t')
      const patch = git('diff', range, '--', filename)
      return {
        sha: pr.head,
        filename,
        status: patch.includes('new file mode') ? 'added' : 'modified',
        additions: Number(additions),
        deletions: Number(deletions),
        changes: Number(additions) + Number(deletions),
        patch: patch.slice(patch.indexOf('@@')),
      }
    })
}

const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  if (['localhost', '127.0.0.1'].includes(url.hostname)) return real(input, init)
  if (url.hostname !== 'api.github.com') throw new Error(`The pictures reach no network: ${url.hostname}`)
  const path = url.pathname
  const open = pulls()
  const one = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/.exec(path)
  const parts = /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/files$/.exec(path)
  const head = url.searchParams.get('head')?.split(':').at(-1)
  const sha = /\/commits\/(\w+)\/(check-runs|status)$/.exec(path)
  const checked = sha && open.find((pr) => pr.head === sha[1] || pr.branch === sha[1])
  const body =
    path === '/graphql'
      ? graphql(init?.body)
      : one
        ? rest(open.find((pr) => pr.slug === one[1] && pr.number === Number(one[2])) ?? open[0])
        : parts
          ? changed(open.find((pr) => pr.number === Number(parts[2])))
          : path.endsWith('/pulls')
            ? open.filter((pr) => path.includes(pr.slug) && (!head || pr.branch === head)).map(rest)
            : path.endsWith('/check-runs')
              ? { total_count: checked ? CHECKS.length : 0, check_runs: checked ? CHECKS.map(run(checked)) : [] }
              : path.endsWith('/status')
                ? { state: checked?.passed === false ? 'pending' : 'success', statuses: [] }
                : path === '/user'
                  ? person
                  : []
  if (process.env.SHOWCASE_LOG_GITHUB) console.log('github', path, url.search)
  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json', etag: `"${path}${cues().length}${open.length}${merged.size}"` },
  })
}
