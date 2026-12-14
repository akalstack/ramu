import { describe, expect, it } from 'vitest'
import { firstSentenceTitle } from '../src/text'

describe('firstSentenceTitle', () => {
  it('takes the first sentence, cut to a line', () => {
    expect(firstSentenceTitle('Check each commit is on main. Then push.')).toBe('Check each commit is on main')
    const long = firstSentenceTitle(`${'word '.repeat(40)}end`)
    expect(long.length).toBeLessThanOrEqual(80)
    expect(long.endsWith('…')).toBe(true)
  })
})
