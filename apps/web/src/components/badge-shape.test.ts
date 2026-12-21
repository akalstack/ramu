import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BADGE_COUNT_SHAPE, BADGE_SHAPE } from './tone'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('the shared badge shape', () => {
  it('is the pull request badge: 20px, 7px sides, a capsule, the badge text size', () => {
    for (const token of ['h-5', 'px-[7px]', 'rounded-full', 'text-badge', 'leading-none', 'font-semibold']) {
      expect(BADGE_SHAPE).toContain(token)
    }
    expect(BADGE_COUNT_SHAPE).toContain('text-badge')
  })

  it('is what Pill, Badge, CountBadge and the pull request chips draw from', () => {
    expect(source('./tone.tsx')).toContain('BADGE_SHAPE,')
    expect(source('./ui/badge.tsx')).toContain('BADGE_SHAPE')
    expect(source('./count-badge.tsx')).toContain('BADGE_COUNT_SHAPE')
    expect(source('../git/PullRequestIcon.tsx')).not.toContain('text-[length:11.5px]')
    expect(source('../plugins/TrustBadge.tsx')).toContain('BADGE_SHAPE')
  })
})
