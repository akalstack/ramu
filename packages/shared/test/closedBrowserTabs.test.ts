import { expect, it } from 'vitest'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { hasClosedTab, rememberClosedTabs, takeClosedTab } from '../src/closedBrowserTabs'

const page = (url: string, profileId = 'default') => ({ url, profileId }) as BrowserTabInfo

it('reopens the most recently closed pages of a thread in reverse order, keeping their profile', () => {
  rememberClosedTabs('host', 'one', [page('https://a.test/'), page('https://b.test/', 'work')])
  rememberClosedTabs('host', 'one', [page('https://c.test/')])
  expect(hasClosedTab('host', 'two')).toBe(false)
  expect(hasClosedTab('other-host', 'one')).toBe(false)
  expect(takeClosedTab('host', 'one')).toEqual({ url: 'https://c.test/', profileId: 'default' })
  expect(takeClosedTab('host', 'one')).toEqual({ url: 'https://b.test/', profileId: 'work' })
  expect(takeClosedTab('host', 'one')?.url).toBe('https://a.test/')
  expect(hasClosedTab('host', 'one')).toBe(false)
  expect(takeClosedTab('host', 'one')).toBeUndefined()
})

it('skips blank and internal pages and keeps only the latest ten per thread', () => {
  rememberClosedTabs('host', 'blank', [page('about:blank'), page('')])
  expect(hasClosedTab('host', 'blank')).toBe(false)
  rememberClosedTabs(
    'host',
    'many',
    Array.from({ length: 12 }, (_, index) => page(`https://site.test/${index}`)),
  )
  const reopened: string[] = []
  for (let next = takeClosedTab('host', 'many'); next; next = takeClosedTab('host', 'many')) reopened.push(next.url)
  expect(reopened).toHaveLength(10)
  expect(reopened[0]).toBe('https://site.test/11')
  expect(reopened.at(-1)).toBe('https://site.test/2')
})

it('forgets the threads closed in least recently once fifty are remembered', () => {
  for (let index = 0; index < 51; index++) rememberClosedTabs('bounded', `thread-${index}`, [page('https://x.test/')])
  expect(hasClosedTab('bounded', 'thread-0')).toBe(false)
  expect(hasClosedTab('bounded', 'thread-50')).toBe(true)
})
