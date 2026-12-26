import { describe, expect, it } from 'vitest'
import { withHiddenContext } from '../src/chat/visibleMessage'
import { mergedIssueRows, type IssueList, type IssueRow } from '../src/issues'
import {
  PLAN_FIRST_LINE,
  briefText,
  issueForHost,
  issueHome,
  issueRepository,
  planFirstPrompt,
  projectIssue,
  startedWork,
  withIssueLine,
  withIssueRepository,
} from '../src/issueStart'

const url = 'https://github.com/acme/api/issues/12'
const row = (change: Partial<IssueRow> = {}, issue: object = {}) =>
  ({
    host: 'mac',
    projectId: null,
    projectName: null,
    issue: { id: url, tracker: 'github', key: 'acme/api#12', url, title: 'Crash', threads: [], ...issue },
    ...change,
  }) as unknown as IssueRow
const repo = (id: string, repository?: string) => ({ id, name: id, repository })
const host = (id: string, projects: ReturnType<typeof repo>[], online = true) => ({ host: id, online, projects })

describe('the brief', () => {
  it('adds the plan-first line to what is typed and keeps the hidden context last', () => {
    const prompt = withHiddenContext('Work on a/b#1: Fix', 'Issue: https://x.test/1')
    expect(planFirstPrompt(prompt)).toBe(
      withHiddenContext(`Work on a/b#1: Fix\n\n${PLAN_FIRST_LINE}`, 'Issue: https://x.test/1'),
    )
    expect(planFirstPrompt('Just text')).toBe(`Just text\n\n${PLAN_FIRST_LINE}`)
  })

  it('shows as plain text, without the context markers', () => {
    expect(briefText(withHiddenContext('Work on A-1: Fix', 'Issue: u\n\nBody'))).toBe(
      'Work on A-1: Fix\n\nIssue: u\n\nBody',
    )
  })
})

describe('where an issue’s repository is', () => {
  it('names the repository only for forge issues', () => {
    expect(issueRepository({ tracker: 'github', key: 'acme/api#12', url })).toEqual({
      name: 'acme/api',
      origin: 'github.com',
    })
    expect(
      issueRepository({
        tracker: 'gitlab',
        key: 'group/sub/app#3',
        url: 'https://git.acme.test/group/sub/app/-/issues/3',
      }),
    ).toEqual({
      name: 'group/sub/app',
      origin: 'git.acme.test',
      cloneUrl: 'https://git.acme.test/group/sub/app.git',
    })
    expect(issueRepository({ tracker: 'jira', key: 'ABC-123', url: 'https://acme.test/ABC-123' })).toBeNull()
  })

  it('is here by its remote, whatever it is called', () => {
    const projects = [repo('api', 'github.com/other/api'), repo('server', 'github.com/acme/api')]
    expect(issueHome(row(), 'mac', [host('mac', projects)])).toMatchObject({ kind: 'here', project: { id: 'server' } })
    // An entry of several repositories holds it too.
    expect(
      issueHome(row(), 'mac', [host('mac', [repo('mono', 'github.com/acme/api+github.com/acme/web')])]),
    ).toMatchObject({ kind: 'here', project: { id: 'mono' } })
  })

  it('takes the repository its own host matched, as a fork reads issues through another remote', () => {
    expect(
      issueHome(row({ projectId: 'fork' }), 'mac', [host('mac', [repo('fork', 'github.com/ada/api')])]),
    ).toMatchObject({ kind: 'here', project: { id: 'fork' } })
  })

  it('is on another host in reach', () => {
    const studio = host('studio', [repo('api', 'github.com/acme/api')])
    expect(issueHome(row(), 'mac', [host('mac', [repo('web', 'github.com/acme/web')]), studio])).toMatchObject({
      kind: 'elsewhere',
      host: 'studio',
    })
    expect(issueHome(row(), 'mac', [host('mac', []), { ...studio, online: false }]).kind).toBe('missing')
  })

  it('never falls back to an unrelated repository, or one of the same name', () => {
    const only = [repo('api', 'github.com/other/api'), repo('api', 'gitlab.com/acme/api'), repo('api')]
    expect(issueHome(row(), 'mac', [host('mac', only)])).toEqual({
      kind: 'missing',
      repository: { name: 'acme/api', origin: 'github.com' },
    })
  })

  it('is unknown for a tracker with no repository, even one matched by name', () => {
    const jira = row({ projectId: 'api' }, { tracker: 'jira', key: 'API-4', url: 'https://acme.test/browse/API-4' })
    expect(issueHome(jira, 'mac', [host('mac', [repo('api')])])).toEqual({ kind: 'unknown' })
  })
})

describe('work already on an issue', () => {
  it('opens what is still going on before what is done, and a project before a thread', () => {
    const old = { taskId: 'old', title: '', project: true as const }
    const thread = { taskId: 'thread', title: '' }
    const project = { taskId: 'project', title: '', project: true as const }
    const done = ({ taskId }: { taskId: string }) => taskId === 'old'
    expect(startedWork([old, thread, project], done)).toBe(project)
    expect(startedWork([old, thread], done)).toBe(thread)
    expect(startedWork([old], done)).toBe(old)
    expect(startedWork([], done)).toBeUndefined()
  })

  it('is found on every host, also one that does not list the issue', () => {
    const listed = { ...row().issue, updatedAt: 1, threads: [{ taskId: 't1', title: 'Crash' }] }
    const list = (issues: object[], linked: IssueList['linked'] = []) =>
      ({ issues, linked, projects: [], trackers: [], errors: [], available: true, more: false }) as unknown as IssueList
    const [merged] = mergedIssueRows([
      { host: 'mac', list: list([listed], [{ url, threads: [{ taskId: 't1', title: 'Crash' }] }]) },
      { host: 'studio', list: list([], [{ url, threads: [{ taskId: 'p1', title: 'Crash', project: true }] }]) },
    ])
    expect(merged!.issue.threads).toEqual([
      { taskId: 't1', title: 'Crash' },
      { taskId: 'p1', title: 'Crash', project: true, host: 'studio' },
    ])
  })
})

describe('the New project page', () => {
  const brief = withHiddenContext('Work on acme/api#12: Crash', 'Issue: body')
  const issue = projectIssue(row(), brief, null)

  it('writes the issue’s line without losing what the person wrote', () => {
    expect(issue).toMatchObject({ typed: 'Work on acme/api#12: Crash', hidden: 'Issue: body', filled: false })
    expect(withIssueLine('', issue)).toBe(issue.typed)
    expect(withIssueLine('Be careful', issue)).toBe(`${issue.typed}\n\nBe careful`)
    expect(withIssueLine(`${issue.typed}\n\nBe careful`, issue)).toBe(`${issue.typed}\n\nBe careful`)
    const next = projectIssue(row(), 'Work on another', { ...issue, placed: 'api' })
    expect(withIssueLine(issue.typed, next)).toBe('Work on another')
  })

  it('swaps the repository of the issue it replaces and keeps the person’s own', () => {
    const picked = [
      { kind: 'repository' as const, id: 'api' },
      { kind: 'folder' as const, path: '/notes' },
    ]
    const next = projectIssue(row(), 'Work on another', { ...issue, placed: 'api' })
    expect(withIssueRepository(picked, next, 'web')).toEqual([picked[1], { kind: 'repository', id: 'web' }])
    expect(withIssueRepository(picked, issue, 'api')).toEqual(picked)
    expect(issueForHost({ ...issue, placed: 'api' }, true)).toMatchObject({ placed: null, filled: true })
  })
})
