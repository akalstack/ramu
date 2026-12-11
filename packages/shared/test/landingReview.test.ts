import { describe, expect, it } from 'vitest'
import {
  REVIEW_DIFF_LIMIT,
  blamedBranches,
  clipDiff,
  parseLandingReview,
  reviewCost,
  reviewFailure,
  type LandingFinding,
} from '../src/landingReview'

describe('pre-land review', () => {
  it('reads findings from an answer with prose or a fence around the array, and grades unknowns as notes', () => {
    const answer =
      'Here you go:\n```json\n[{"severity":"blocking","kind":"security","file":"a.ts","line":3,"text":"SQL built from input"},' +
      '{"severity":"maybe","kind":"style","text":"rename"},{"severity":"note","text":""}]\n```'
    expect(parseLandingReview(answer)).toEqual([
      { severity: 'blocking', kind: 'security', file: 'a.ts', line: 3, text: 'SQL built from input' },
      { severity: 'note', kind: 'other', text: 'rename' },
    ])
    expect(parseLandingReview('[]')).toEqual([])
    expect(parseLandingReview('I could not review this.')).toBeNull()
  })

  it('cuts a large diff at a file boundary and says so', () => {
    const file = (name: string, size: number) => `diff --git a/${name} b/${name}\n${'+x\n'.repeat(size / 3)}`
    const diff = file('a.ts', REVIEW_DIFF_LIMIT * 0.9) + '\n' + file('b.ts', REVIEW_DIFF_LIMIT)
    const clipped = clipDiff(diff)
    expect(clipped.truncated).toBe(true)
    expect(clipped.diff).not.toContain('b/b.ts')
    expect(clipDiff('small')).toEqual({ diff: 'small', truncated: false })
  })

  it('sends a blocking finding back to the branches that changed its file, or to all when none did', () => {
    const branches = [
      { id: 'api', files: ['api.ts'] },
      { id: 'web', files: ['web.ts'] },
    ]
    const finding = (file?: string, severity: LandingFinding['severity'] = 'blocking'): LandingFinding => ({
      severity,
      kind: 'regression',
      text: 'breaks',
      ...(file ? { file } : {}),
    })
    expect(blamedBranches([finding('web.ts'), finding('api.ts', 'note')], branches)).toEqual(['web'])
    expect(blamedBranches([finding()], branches)).toEqual(['api', 'web'])
    expect(blamedBranches([finding('other.ts')], branches)).toEqual(['api', 'web'])
  })

  it('tells the thread the blocking findings first, then the notes', () => {
    const text = reviewFailure([
      { severity: 'note', kind: 'tests', text: 'add a test' },
      { severity: 'blocking', kind: 'security', file: 'a.ts', line: 2, text: 'token logged' },
    ])
    expect(text.indexOf('token logged')).toBeLessThan(text.indexOf('add a test'))
    expect(text).toContain('[security] a.ts:2: token logged')
  })

  it('shows a cost in dollars and cents', () => {
    expect(reviewCost(0.0412)).toBe('$0.04')
    expect(reviewCost(0.001)).toBe('<$0.01')
    expect(reviewCost(undefined)).toBeUndefined()
  })
})
