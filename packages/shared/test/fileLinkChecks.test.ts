import { describe, expect, it } from 'vitest'
import { FileLinkChecks, batchFileLinkChecks, fileLinkLook, type FileLinkMatch } from '../src/workspace/fileLinkChecks'

const match = (path: string): FileLinkMatch => ({ repoId: 'repo', repoName: 'repo', path })
const flush = () => new Promise((settle) => setTimeout(settle, 0))

describe('file link checks', () => {
  it('reads a path as a link only once it opens something, and asks when it names several', () => {
    expect(fileLinkLook('pending')).toBe('plain')
    expect(fileLinkLook([])).toBe('plain')
    expect(fileLinkLook([match('a.ts')])).toBe('link')
    expect(fileLinkLook([match('a/x.ts'), match('b/x.ts')])).toBe('choose')
    // A host that cannot check keeps paths links, as they were.
    expect(fileLinkLook('unchecked')).toBe('link')
  })

  it('asks the host once for the paths drawn together, in bounded calls', async () => {
    const calls: string[][] = []
    let run = () => {}
    const check = batchFileLinkChecks(
      async (hrefs) => {
        calls.push(hrefs)
        return hrefs.map((href) => (href.startsWith('missing') ? [] : [match(href)]))
      },
      (next) => (run = next),
    )
    const hrefs = Array.from({ length: 150 }, (_, index) => `src/${index}.ts`)
    const answers = Promise.all([...hrefs, 'missing.ts', 'src/0.ts'].map((href) => check(href)))
    run()
    const results = await answers
    expect(calls.map((call) => call.length)).toEqual([100, 51])
    expect(results[0]).toEqual([match('src/0.ts')])
    expect(results[150]).toEqual([])
    expect(results[151]).toEqual([match('src/0.ts')])
  })

  it('leaves paths links when the host cannot answer', async () => {
    const check = batchFileLinkChecks(() => Promise.reject(new Error('Unknown method')))
    expect(await check('src/a.ts')).toBe('unchecked')
  })

  it('keeps answers for the session, and checks again after files change only when asked', async () => {
    const calls: string[][] = []
    let exists = true
    const checks = new FileLinkChecks(async (hrefs) => {
      calls.push(hrefs)
      return hrefs.map((href) => (exists ? [match(href)] : []))
    })
    let drawn = 0
    const off = checks.subscribe(() => drawn++)
    const before = checks.snapshot()
    checks.request(['src/a.ts', 'src/a.ts', 'src/b.ts'])
    checks.request(['src/a.ts'])
    expect(checks.snapshot().get('src/a.ts')).toBeUndefined()
    await flush()
    await flush()
    expect(calls).toEqual([['src/a.ts', 'src/b.ts']])
    expect(checks.snapshot()).not.toBe(before)
    expect(checks.snapshot().get('src/a.ts')).toEqual([match('src/a.ts')])
    expect(drawn).toBe(2)
    checks.request(['src/a.ts'])
    await flush()
    expect(calls).toHaveLength(1)
    exists = false
    checks.invalidate()
    // What is known keeps showing until the new answer.
    expect(checks.snapshot().get('src/a.ts')).toEqual([match('src/a.ts')])
    checks.request(['src/a.ts'])
    await flush()
    await flush()
    expect(calls.at(-1)).toEqual(['src/a.ts'])
    expect(checks.snapshot().get('src/a.ts')).toEqual([])
    off()
  })
})
