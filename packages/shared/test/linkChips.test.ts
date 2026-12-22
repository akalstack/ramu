import { describe, expect, it } from 'vitest'
import {
  linkChips,
  pastedThreadLink,
  pullRequestChipSource,
  pullRequestOptions,
  threadChipSource,
  threadOptions,
  typedPullRequest,
} from '../src/chat/linkChips'
import { threadLinkTaskId } from '../src/chat/chatReferences'
import { atomTyping, composerDraft, deleteDraftAtom } from '../src/chat/composerDraft'
import { draftChip } from '../src/chat/referenceChip'

const pr = (number: number, state: 'open' | 'closed' | 'merged' = 'open', title = `Change ${number}`) => ({
  number,
  title,
  state,
  url: `https://github.com/acme/app/pull/${number}`,
})

describe('thread and pull request links', () => {
  it('writes a thread as a titled Markdown link that reads back to the same thread and title', () => {
    const source = threadChipSource('Fix [login]\n\\ bug', 'task-1')
    expect(source).toBe('[Fix \\[login\\] \\\\ bug](ramu-thread:task-1)')
    expect(linkChips(source)).toEqual([
      { kind: 'thread', start: 0, end: source.length, source, label: 'Fix [login] \\ bug', target: 'task-1' },
    ])
    expect(threadLinkTaskId('ramu-thread:task-1')).toBe('task-1')
    // A thread with no title yet still names itself.
    expect(threadChipSource('  ', 'task-2')).toBe('[task-2](ramu-thread:task-2)')
  })

  it('reads a bare thread link pasted alone as that thread’s chip, when the thread is known', () => {
    const threads = [{ id: 'task-1', title: 'Fix login' }]
    expect(pastedThreadLink('ramu-thread:task-1', threads)).toBe('[Fix login](ramu-thread:task-1)')
    expect(pastedThreadLink(' ramu-thread:task-1\n', threads)).toBe(' [Fix login](ramu-thread:task-1)\n')
    for (const text of [
      'ramu-thread:task-2',
      'see ramu-thread:task-1',
      'ramu-thread:task-1/session/4',
      '[Mine](ramu-thread:task-1)',
      'task-1',
      '',
    ])
      expect(pastedThreadLink(text, threads)).toBeNull()
  })

  it('writes a pull request as its number and title linked to its page', () => {
    const source = pullRequestChipSource(pr(12, 'open', 'Add login'))
    expect(source).toBe('[#12 Add login](https://github.com/acme/app/pull/12)')
    expect(linkChips(`See ${source} now`)).toMatchObject([
      { kind: 'pull-request', start: 4, label: '#12 Add login', target: 'https://github.com/acme/app/pull/12' },
    ])
    // GitLab writes `!12`; its merge request reads as a chip too.
    expect(linkChips('[!7 Fix](https://gitlab.com/a/b/-/merge_requests/7)')).toHaveLength(1)
  })

  it('leaves other links, images and mismatched numbers as Markdown', () => {
    for (const text of [
      '[docs](https://example.com)',
      '[#12 Wrong](https://github.com/acme/app/pull/13)',
      '[#12 Issue](https://github.com/acme/app/issues/12)',
      '![shot](ramu-thread:task-1)',
      '[thread](ramu-thread:)',
    ])
      expect(linkChips(text)).toEqual([])
  })
})

describe('thread and pull request chips in the draft', () => {
  const thread = threadChipSource('Fix login', 'task-1')
  const pull = pullRequestChipSource(pr(12))

  it('shows each as one chip beside other references, and draws its words', () => {
    const value = `Compare ${thread} with ${pull} and @src/a.ts now`
    const { chips, segments } = composerDraft(value)
    expect(chips.map((chip) => chip.kind)).toEqual(['thread', 'pull-request', 'file'])
    expect(segments.map((segment) => segment.source).join('')).toBe(value)
    expect(draftChip(chips[0]!)).toEqual({ kind: 'thread', label: 'Fix login', title: 'Fix login', target: 'task-1' })
    expect(draftChip(chips[1]!)).toMatchObject({ kind: 'pull-request', label: '#12 Change 12' })
  })

  it('takes a chip whole with Backspace, with the space after it', () => {
    const value = `See ${thread} now`
    expect(deleteDraftAtom(value, 4 + thread.length, 'Backspace')).toEqual({ value: 'See now', caret: 4 })
  })

  it('keeps references inside a title and links in code as they are', () => {
    const titled = threadChipSource('Use $deploy on @src/a.ts', 'task-1')
    expect(composerDraft(`${titled} `).chips.map((chip) => chip.kind)).toEqual(['thread'])
    expect(composerDraft(`\`${thread}\` and\n\`\`\`\n${pull}\n\`\`\``).chips).toEqual([])
  })

  it('starts words typed right after a pasted chip apart from it', () => {
    const value = `See ${thread}`
    const atoms = composerDraft(value).chips
    expect(atomTyping(value, atoms, value.length, 'a')).toEqual({ text: ' a', caret: value.length + 2 })
  })
})

describe('what # and @ offer', () => {
  it('lists open pull requests first, newest number first, by number or title', () => {
    const list = [pr(3, 'merged'), pr(10), pr(12, 'closed'), pr(11, 'open', 'Login page'), pr(10)]
    expect(pullRequestOptions(list, '').map((entry) => entry.number)).toEqual([11, 10, 12, 3])
    expect(pullRequestOptions(list, '1').map((entry) => entry.number)).toEqual([11, 10, 12])
    expect(pullRequestOptions(list, 'login').map((entry) => entry.number)).toEqual([11])
  })

  it('lists threads by title, most recently active first, without the current or archived ones', () => {
    const threads = [
      { id: 'a', title: 'Fix login', lastActiveAt: 1 },
      { id: 'b', title: 'Login page', lastActiveAt: 3 },
      { id: 'c', title: 'Here', lastActiveAt: 9 },
      { id: 'd', title: 'Old login', lastActiveAt: 5, status: 'archived' },
    ]
    expect(threadOptions(threads, '', 'c').map((entry) => entry.id)).toEqual(['b', 'a'])
    expect(threadOptions(threads, 'login').map((entry) => entry.id)).toEqual(['b', 'a'])
  })

  it('turns a typed #number and space into the pull request chip when the number is known', () => {
    const list = [pr(12, 'open', 'Add login')]
    expect(typedPullRequest('See #12 later', 7, list)).toEqual({
      start: 4,
      end: 7,
      insertion: '[#12 Add login](https://github.com/acme/app/pull/12) ',
    })
    expect(typedPullRequest('#12', 3, list)?.start).toBe(0)
    expect(typedPullRequest('See #13', 7, list)).toBeNull()
    expect(typedPullRequest('issue#12', 8, list)).toBeNull()
    expect(typedPullRequest('See #12x', 8, list)).toBeNull()
  })
})
