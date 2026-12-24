import { describe, expect, it } from 'vitest'
import type { PullRequestFile } from '../src/types'
import { carryComments, reviewToSend, unplacedText, type LineComment } from '../src/review/carryComments'

const file = (patch: string, extra: Partial<PullRequestFile> = {}): PullRequestFile => ({
  path: 'src/a.ts',
  status: 'modified',
  additions: 1,
  deletions: 0,
  patch,
  ...extra,
})
const before = [file('@@ -1,3 +1,6 @@\n const a = 1\n+const b = 2\n+const c = 3\n+}\n const d = 4\n const e = 5')]
const on = (line: number, startLine?: number): LineComment => ({
  path: 'src/a.ts',
  line,
  ...(startLine ? { startLine } : {}),
  body: 'Why?',
})

describe('comments when newer commits are loaded', () => {
  it('stay where they are when their file did not change, whatever the line says', () => {
    const comments = [on(2), on(4)]
    expect(carryComments(before, [file(before[0]!.patch!)], comments)).toEqual(comments)
  })

  it('follow their lines when code was added above, a block as a whole', () => {
    const after = [
      file(
        '@@ -1,3 +1,8 @@\n+// one\n+// two\n const a = 1\n+const b = 2\n+const c = 3\n+}\n const d = 4\n const e = 5',
      ),
    ]
    expect(carryComments(before, after, [on(2), on(3, 2)])).toEqual([on(4), on(5, 4)])
  })

  it('follow a renamed file', () => {
    const after = [file(before[0]!.patch!, { path: 'src/b.ts', previousPath: 'src/a.ts', status: 'renamed' })]
    expect(carryComments(before, after, [on(2)])).toEqual([{ ...on(2), path: 'src/b.ts' }])
  })

  it('are kept with their code, not put on another line, when the line changed, split or left the diff', () => {
    const after = [
      file('@@ -1,3 +1,7 @@\n const a = 1\n+const b = 20\n+const c = 3\n+}\n const d = 4\n+const x = 0\n const e = 5'),
    ]
    expect(carryComments(before, after, [on(2), on(6, 5), on(3)])).toEqual([
      { ...on(2), unplaced: 'const b = 2' },
      { ...on(6, 5), unplaced: 'const d = 4\nconst e = 5' },
      on(3),
    ])
    expect(carryComments(before, [], [on(2)])).toEqual([{ ...on(2), unplaced: 'const b = 2' }])
  })

  it('never match a lone brace to one elsewhere', () => {
    const after = [file('@@ -1,1 +1,3 @@\n+if (z) {\n+}\n+done()')]
    expect(carryComments(before, after, [on(4)])[0]!.unplaced).toBe('}')
  })

  it('stay unplaced through a later load', () => {
    const lost = { ...on(2), unplaced: 'const b = 2' }
    expect(carryComments(before, before, [lost])).toEqual([lost])
  })
})

it('sends comments whose lines changed in the summary, with their code, and the others on their lines', () => {
  const lost = { ...on(3, 2), unplaced: 'const b = 2\nconst c = 3' }
  expect(reviewToSend(' Looks good ', [on(6), lost])).toEqual({
    body: 'Looks good\n\n`src/a.ts`, lines 2–3 before the latest commits:\n\n```\nconst b = 2\nconst c = 3\n```\n\nWhy?',
    comments: [on(6)],
  })
  expect(reviewToSend('', [on(6)])).toEqual({ body: '', comments: [on(6)] })
  expect(unplacedText([on(6)])).toBeNull()
  expect(unplacedText([lost])![0]).toContain('1 comment')
  expect(unplacedText([lost, lost])![1]).toEqual({ 0: '2' })
})
