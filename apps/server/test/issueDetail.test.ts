import { describe, expect, it, vi } from 'vitest'
import { adfMarkdown } from '../src/connectors/adfMarkdown'
import { parseJiraDetail, parseLinearDetail, TRACKERS } from '../src/connectors/trackers'
import { parseGithubDetail } from '../src/workspace/forge/trackerIssues'
import { parseGitlabDetail } from '../src/workspace/forge/gitlab'

const text = (value: string, ...marks: object[]) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) })
const p = (...content: object[]) => ({ type: 'paragraph', content })
const doc = (...content: object[]) => ({ type: 'doc', version: 1, content })

describe('Jira text as Markdown', () => {
  it('keeps headings, emphasis, links, code, lists and tables', () => {
    const cell = (type: string, value: string) => ({ type, content: [p(text(value))] })
    expect(
      adfMarkdown(
        doc(
          { type: 'heading', attrs: { level: 2 }, content: [text('Steps')] },
          p(
            text('Open '),
            text('the app ', { type: 'strong' }),
            text('docs', { type: 'link', attrs: { href: 'https://x.test/a' } }),
            text(' or '),
            text('run()', { type: 'code' }),
          ),
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [
                  p(text('one')),
                  { type: 'orderedList', content: [{ type: 'listItem', content: [p(text('inner'))] }] },
                ],
              },
              { type: 'listItem', content: [p(text('two'))] },
            ],
          },
          { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = `b`')] },
          {
            type: 'table',
            content: [
              { type: 'tableRow', content: [cell('tableHeader', 'Field'), cell('tableHeader', 'Value')] },
              { type: 'tableRow', content: [cell('tableCell', 'a|b'), cell('tableCell', 'Mac')] },
            ],
          },
        ),
      ),
    ).toBe(
      [
        '## Steps',
        'Open **the app** [docs](<https://x.test/a>) or `run()`',
        '- one\n  1. inner\n- two',
        '```ts\nconst a = `b`\n```',
        '| Field | Value |\n| --- | --- |\n| a\\|b | Mac |',
      ].join('\n\n'),
    )
  })

  it('keeps typed characters as text, and drops a link that is not a web or mail address', () => {
    expect(adfMarkdown(doc(p(text('<script> *not* bold [x]'))))).toBe('\\<script\\> \\*not\\* bold \\[x\\]')
    expect(adfMarkdown(doc(p(text('# 1 thing'))))).toBe('\\# 1 thing')
    expect(adfMarkdown(doc(p(text('x', { type: 'link', attrs: { href: 'javascript:alert(1)' } }))))).toBe('x')
    expect(adfMarkdown('Plain server text')).toBe('Plain server text')
    expect(adfMarkdown(null)).toBe('')
  })
})

it('reads a GitHub issue with its labels and visible comments', () => {
  const detail = parseGithubDetail({
    body: '| a | b |',
    createdAt: '2026-01-02T00:00:00Z',
    author: { login: 'ada', avatarUrl: 'https://avatars.test/a' },
    labels: { nodes: [{ name: 'bug', color: 'd73a4a' }] },
    milestone: { title: '1.1' },
    comments: {
      totalCount: 60,
      nodes: [
        { id: 'c1', body: 'Hi', createdAt: '2026-01-03T00:00:00Z', url: 'https://x.test/c1', author: null },
        {
          id: 'c2',
          body: 'spam',
          createdAt: '2026-01-03T00:00:00Z',
          url: 'https://x.test/c2',
          author: null,
          isMinimized: true,
        },
      ],
    },
  })
  expect(detail).toMatchObject({
    body: '| a | b |',
    author: { name: 'ada', avatarUrl: 'https://avatars.test/a' },
    labels: [{ name: 'bug', color: 'd73a4a' }],
    milestone: '1.1',
    more: true,
  })
  expect(detail.comments.map((comment) => comment.id)).toEqual(['c1'])
})

it('reads a GitLab issue and leaves out the notes GitLab wrote itself', () => {
  const detail = parseGitlabDetail(
    { iid: 3, title: 'x', web_url: 'https://gitlab.test/g/p/-/issues/3', description: '**md**', labels: ['ui'] },
    [
      { id: 1, body: 'changed the label', system: true },
      { id: 2, body: 'Seen', author: { username: 'bo' }, created_at: '2026-01-03T00:00:00Z' },
    ],
  )
  expect(detail).toMatchObject({ body: '**md**', labels: [{ name: 'ui' }], more: false })
  expect(detail.comments).toMatchObject([{ body: 'Seen', url: 'https://gitlab.test/g/p/-/issues/3#note_2' }])
})

it('reads a Linear issue, whose missing priority is none', () => {
  const issue = (priority: number, priorityLabel: string) =>
    parseLinearDetail({
      issue: { description: 'Slow', priority, priorityLabel, labels: { nodes: [{ name: 'perf', color: '#ff0000' }] } },
    })
  expect(issue(0, 'No priority')).toMatchObject({ body: 'Slow', priority: null, labels: [{ color: 'ff0000' }] })
  expect(issue(1, 'Urgent').priority).toBe('Urgent')
})

it('reads a Jira issue and its latest comments from the signed-in site', async () => {
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const { pathname } = new URL(String(input))
    return new Response(
      JSON.stringify(
        pathname.endsWith('/comment')
          ? { total: 1, comments: [{ id: '9', author: { displayName: 'Bo' }, body: doc(p(text('Yes'))) }] }
          : { fields: { description: doc(p(text('Broken'))), labels: ['ops'], priority: { name: 'High' } } },
      ),
    )
  })
  const key = { token: 'secret', fields: { site: 'https://acme.atlassian.net', email: 'a@b.test' } }
  const detail = await TRACKERS.jira.issue(key, fetcher, 'OPS-1')
  expect(detail).toMatchObject({ body: 'Broken', priority: 'High', labels: [{ name: 'ops' }], more: false })
  expect(detail.comments).toMatchObject([
    { body: 'Yes', author: { name: 'Bo' }, url: 'https://acme.atlassian.net/browse/OPS-1?focusedCommentId=9' },
  ])
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(parseJiraDetail({}, {}, 'x')).toMatchObject({ body: '', comments: [], more: false })
})
