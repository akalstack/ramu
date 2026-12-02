import { beforeEach, expect, it, vi } from 'vitest'
import { conversation, conversationReply, replyToThread } from '../src/workspace/forge/githubPulls'
import { forgeRemoteOf, githubGraphql } from '../src/workspace/forge/github'

vi.mock('../src/workspace/forge/github', async (load) => ({
  ...(await load<typeof import('../src/workspace/forge/github')>()),
  forgeRemoteOf: vi.fn(),
  githubGraphql: vi.fn(),
}))

const URL = 'https://github.com/o/r/pull/7'
const human = (body: string, more: Partial<Parameters<typeof conversationReply>[0]> = {}) => ({
  author: 'mona',
  bot: false,
  own: false,
  body,
  ...more,
})

beforeEach(() => {
  vi.mocked(githubGraphql).mockReset()
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', protocol: 'https', owner: 'o', repo: 'r' })
})

it('quotes the first line a reply answers and mentions its author', () => {
  expect(conversationReply(human('Can we cache this?\nIt runs every time.'), '  Yes, done.  ')).toBe(
    '> Can we cache this?\n\n@mona Yes, done.',
  )
  // A reply that opens a block keeps it whole; a comment with no prose adds no quote.
  expect(conversationReply(human('Why?'), '- one\n- two')).toBe('> Why?\n\n@mona\n\n- one\n- two')
  expect(conversationReply(human(''), 'Hi')).toBe('@mona Hi')
})

it('skips quote marks, fences and hidden notes, cuts a long line, and never mentions bots or the replier', () => {
  const quoted = conversationReply(human(`<!-- marker -->\n\n> > ${'word '.repeat(40)}`), 'Ok').split('\n')[0]!
  expect(quoted.startsWith('> word word')).toBe(true)
  expect(quoted.endsWith('…')).toBe(true)
  expect(conversationReply(human('```\ncode\n```'), 'Ok')).toBe('> code\n\n@mona Ok')
  expect(conversationReply(human('@dependabot rebase', { bot: true }), 'Thanks')).toBe('> @dependabot rebase\n\nThanks')
  expect(conversationReply(human('Note', { own: true }), 'More')).toBe('> Note\n\nMore')
  const long = 'x'.repeat(65_530)
  expect(conversationReply(human('Context'), long)).toBe(long)
})

it('gives each conversation comment the thread id its reply goes to', async () => {
  vi.mocked(githubGraphql).mockResolvedValue({
    repository: {
      pullRequest: {
        comments: {
          nodes: [
            {
              id: 'IC_1',
              author: { login: 'mona', __typename: 'User' },
              authorAssociation: 'MEMBER',
              body: 'Hi',
              createdAt: '2026-11-01T10:00:00Z',
              viewerDidAuthor: false,
            },
          ],
        },
      },
    },
  })
  const [comment] = await conversation('/repo', URL)
  expect(comment).toMatchObject({ id: 'IC_1', threadId: 'comment:IC_1' })
})

it('answers a conversation comment with a new quoted comment on the same pull request', async () => {
  vi.mocked(githubGraphql)
    .mockResolvedValueOnce({
      node: {
        body: 'Please add a test.',
        viewerDidAuthor: false,
        author: { login: 'mona', __typename: 'User' },
        pullRequest: { id: 'PR_7', number: 7, repository: { nameWithOwner: 'O/R' } },
      },
    })
    .mockResolvedValueOnce({ addComment: { commentEdge: { node: { id: 'IC_2' } } } })
  await expect(replyToThread('/repo', URL, 'comment:IC_1', 'Added.')).resolves.toBe('IC_2')
  expect(vi.mocked(githubGraphql).mock.calls[0]![2]).toEqual({ id: 'IC_1' })
  expect(vi.mocked(githubGraphql).mock.calls[1]![2]).toEqual({
    id: 'PR_7',
    body: '> Please add a test.\n\n@mona Added.',
  })
})

it('refuses to answer a comment from another pull request', async () => {
  vi.mocked(githubGraphql).mockResolvedValueOnce({
    node: {
      body: 'Elsewhere',
      viewerDidAuthor: false,
      author: { login: 'mona', __typename: 'User' },
      pullRequest: { id: 'PR_8', number: 8, repository: { nameWithOwner: 'o/r' } },
    },
  })
  await expect(replyToThread('/repo', URL, 'comment:IC_9', 'Hi')).rejects.toThrow('not on pull request #7')
  expect(githubGraphql).toHaveBeenCalledTimes(1)
})
