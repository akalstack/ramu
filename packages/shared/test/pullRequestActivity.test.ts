import { describe, expect, it } from 'vitest'
import { issueKeysOf, pullRequestDay } from '../src/pullRequestActivity'

const pr = (
  number: number,
  author: string,
  timeline: { kind: string; actor: string; at: number; verdict?: string }[],
) => ({
  number,
  title: `PROJ-${number} Fix the thing`,
  url: `https://example.com/pr/${number}`,
  headBranch: `feature/PROJ-${number}`,
  author,
  timeline: timeline as never,
})

describe('pullRequestDay', () => {
  it('names what the person did on each pull request that day, leaving out the rest', () => {
    const days = pullRequestDay(
      [
        pr(1, 'me', [{ kind: 'commit', actor: 'me', at: 150 }]),
        pr(2, 'other', [{ kind: 'review', actor: 'Me', at: 160, verdict: 'approved' }]),
        pr(3, 'other', [{ kind: 'review', actor: 'me', at: 170, verdict: 'changes-requested' }]),
        pr(4, 'other', [{ kind: 'commit', actor: 'other', at: 150 }]),
        pr(5, 'me', [{ kind: 'commit', actor: 'me', at: 50 }]),
      ],
      'me',
      100,
      200,
    )
    expect(days.map((day) => [day.number, day.roles])).toEqual([
      [1, ['authored']],
      [2, ['approved']],
      [3, ['reviewed']],
    ])
    expect(days[0]!.issueKeys).toContain('PROJ-1')
  })

  it('returns nothing without knowing who the person is', () => {
    expect(pullRequestDay([pr(1, 'me', [{ kind: 'commit', actor: 'me', at: 150 }])], null, 0, 200)).toEqual([])
  })

  it('finds Jira keys in titles and branch names, lowercase ones too', () => {
    expect(issueKeysOf('ABC-12 and feature/XY-3, also abc-1')).toEqual(['ABC-12', 'XY-3', 'ABC-1'])
  })
})
