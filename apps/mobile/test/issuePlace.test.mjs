import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { issueInLists, searchIssue } = appModule('runtime/issuePlace')
const { issueWork } = appModule('runtime/issueActions')

const URL12 = 'https://github.com/o/r/issues/12'
const issue = (over = {}) => ({
  id: URL12,
  url: URL12,
  tracker: 'github',
  key: 'o/r#12',
  title: 'Login fails',
  state: 'open',
  projectId: null,
  threads: [],
  pullRequests: [],
  updatedAt: 1,
  ...over,
})
const list = (issues = [], over = {}) => ({ available: true, trackers: [], projects: [], issues, errors: [], ...over })

test('an issue’s page reads the newest list that has it, with every host’s work on it', () => {
  const lists = [
    { host: 'a', at: 10, list: list([issue()]) },
    { host: 'a', at: 20, list: list([issue({ state: 'closed' })]) },
    { host: 'a', at: 30, list: list() },
    { host: 'b', at: 5, list: list([], { linked: [{ url: URL12, threads: [{ taskId: 't', title: 'Fix it' }] }] }) },
  ]
  const found = issueInLists(lists, `${URL12}#issuecomment-4`)
  assert.equal(found.row.issue.state, 'closed')
  assert.equal(found.at, 20)
  assert.deepEqual(found.row.issue.threads, [{ taskId: 't', title: 'Fix it', host: 'b' }])
  assert.equal(issueInLists(lists, 'https://github.com/o/r/issues/13'), null)
})

test('a link’s issue is looked for by its number or key, and the first host that has it answers', async () => {
  const asked = []
  const row = await searchIssue(
    ['slow', 'fast'],
    (host, term) => {
      asked.push([host, term])
      return host === 'slow' ? new Promise(() => {}) : Promise.resolve(list([issue({ url: `${URL12}` })]))
    },
    `${URL12}/`,
  )
  assert.equal(row.host, 'fast')
  assert.deepEqual(asked, [
    ['slow', '12'],
    ['fast', '12'],
  ])
})

test('an issue no host has is missing; one that could not be looked for says why', async () => {
  const search = (answer) => searchIssue(['a'], answer, URL12)
  // The same number in another repository is not it.
  const other = issue({ url: 'https://github.com/o/other/issues/12' })
  assert.equal(await search(async () => list([other])), null)
  await assert.rejects(
    search(async () => {
      throw new Error('Timed out')
    }),
    /Timed out/,
  )
  await assert.rejects(
    search(async () => list([], { errors: [{ tracker: 'github', message: 'Sign in again' }] })),
    /Sign in again/,
  )
  // Another tracker's trouble, or a host too old to search, says nothing about this one.
  assert.equal(await search(async () => list([], { errors: [{ tracker: 'jira', message: 'No' }] })), null)
  assert.equal(
    await search(async () => {
      throw new Error('Unknown method: issues.search')
    }),
    null,
  )
})

const project = { id: 'p', name: 'r' }
const kinds = (over) =>
  issueWork({ row: { host: 'a', issue: issue(over?.issue) }, projectHost: 'a', home: { kind: 'unknown' }, ...over })
const names = (works) => works.map((work) => work.kind)

test('the main action goes on with the work there is, else starts a project, else a thread', () => {
  const first = { taskId: 't', title: 'Fix it' }
  const going = kinds({ first, issue: { threads: [{ taskId: 'u', title: 'Older' }, first] } })
  assert.deepEqual(names(going).slice(0, 3), ['open', 'open', 'project'])
  assert.equal(going[0].link, first)
  assert.equal(going[2].again, true)

  assert.deepEqual(names(kinds({ home: { kind: 'here', project } })), [
    'project',
    'thread',
    'plan',
    'edit-brief',
    'copy-prompt',
    'repository',
  ])
  // With no host for projects, a thread starts where the repository is, or in one picked next.
  assert.deepEqual(names(kinds({ projectHost: null, home: { kind: 'here', project } }))[0], 'thread')
  const elsewhere = kinds({ projectHost: null, home: { kind: 'elsewhere', host: 'b', project } })
  assert.deepEqual([elsewhere[0].kind, elsewhere[0].host], ['thread', 'b'])
  assert.deepEqual(names(kinds({ projectHost: null })), ['repository', 'copy-prompt'])
})
