import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OutlineNode } from '@ramu/shared/screenOutline'
import { PageReads } from '../src/browser/reading'

const page = (snapshot: number, nodes: OutlineNode[], url = 'https://a.test/') => ({
  url,
  title: 'A',
  text: '',
  elements: [],
  nodes,
  truncated: false,
  snapshot,
  tab: { id: 't' },
})
const button = (name: string, ref: number): OutlineNode => ({ depth: 0, role: 'button', name, ref })

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const settle = async <T>(work: Promise<T>) => {
  await vi.runAllTimersAsync()
  return work
}

it('reads a page as its address and refs, then the outline', () => {
  const [head, outline] = new PageReads().show('r', 't', page(3, [button('Go', 1)]))
  expect(JSON.parse(head!.text)).toEqual({ url: 'https://a.test/', title: 'A', tabId: 't', snapshot: 3 })
  expect(outline!.text).toBe('[1] button "Go"')
})

it('passes on what a browser from before outlines answers, and compares nothing with it', async () => {
  const reads = new PageReads()
  const old = { url: 'u', text: 'Hello', elements: [{ ref: 1 }], truncated: false, snapshot: 1 }
  expect(reads.show('r', 't', old)).toEqual([{ type: 'text', text: JSON.stringify(old) }])
  const look = vi.fn()
  expect(await settle(reads.after('r', 't', look))).toBeNull()
  expect(look).not.toHaveBeenCalled()
})

it('says what an action changed, looking once more when nothing has yet', async () => {
  const reads = new PageReads()
  reads.show('r', 't', page(3, [button('Go', 1)]))
  const look = vi
    .fn()
    .mockResolvedValueOnce(page(3, [button('Go', 1)]))
    .mockResolvedValue(page(3, [button('Go', 1), button('Close', 2)]))
  expect((await settle(reads.after('r', 't', look)))!.text).toMatch(/snapshot 3\):\n\+ \[2\] button "Close"$/)
  expect(look.mock.calls).toEqual([[3], [3]])
  expect((await settle(reads.after('r', 't', look)))!.text).toBe('Nothing on the page changed yet.')
})

it('shows a short new page at once, names a long one, and leaves an outcome alone when the look fails', async () => {
  const reads = new PageReads()
  const after = async (next: unknown) => {
    reads.show('r', 't', page(3, [button('Go', 1)]))
    return (await settle(reads.after('r', 't', async () => next)))!.text
  }
  expect(await after(page(4, [button('Done', 1)], 'https://a.test/done'))).toBe(
    'The page is now https://a.test/done ("A"), snapshot 4.\n[1] button "Done"',
  )
  const long = Array.from({ length: 200 }, (_, i) => button(`Button ${i}`, i + 1))
  expect(await after(page(4, long))).toMatch(/Read it with browser_snapshot\.$/)
  expect(await after(page(3, long))).toMatch(/Much of the page changed/)
  reads.show('r', 't', page(3, []))
  const failed = reads.after('r', 't', () => Promise.reject(new Error('busy')))
  expect((await settle(failed))!.text).toBe('Read the page to see what came of it.')
})
