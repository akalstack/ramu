import { expect, it } from 'vitest'
import { codeFence, markdownDiff } from '../src/review/lineDiff'

it('shows only the changed lines of a long text, with context and a row where lines are left out', () => {
  const before = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n')
  const after = before.replace('line 6', 'line six')
  expect(markdownDiff(before, after)).toBe(
    ['```diff', '@@ … @@', ' line 4', ' line 5', '-line 6', '+line six', ' line 7', ' line 8', '@@ … @@', '```'].join(
      '\n',
    ),
  )
})

it('fences text with more backticks than it contains, so a code block inside a skill cannot end the fence', () => {
  expect(codeFence('run `x`')).toBe('```\nrun `x`\n```')
  expect(codeFence('```sh\nls\n```', 'markdown')).toBe('````markdown\n```sh\nls\n```\n````')
})
