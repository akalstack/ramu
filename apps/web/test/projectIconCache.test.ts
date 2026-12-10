import { beforeEach, expect, it, vi } from 'vitest'

let cache: typeof import('../src/components/projectIconCache')
beforeEach(async () => {
  vi.resetModules()
  cache = await import('../src/components/projectIconCache')
})

const pick = (fresh: string | null, { known = true, hasImage = true, host = 'b', project = 'p' } = {}) =>
  cache.projectIconSrc({ host, project, known, hasImage, fresh })

it('keeps the last drawn image per host and project, never another host’s', () => {
  cache.rememberProjectIcon('a', 'p', 'data:a')
  cache.rememberProjectIcon('b', 'p', 'data:b')
  expect(cache.lastProjectIcon('a', 'p')).toBe('data:a')
  expect(cache.lastProjectIcon('b', 'p')).toBe('data:b')
  expect(cache.lastProjectIcon('c', 'p')).toBeNull()
  cache.rememberProjectIcon('b', 'p', null)
  expect(cache.lastProjectIcon('b', 'p')).toBeNull()
})

it('draws the last image while the host’s icon list and a new image are still on their way', () => {
  cache.rememberProjectIcon('b', 'p', 'data:old')
  expect(pick(null, { known: false })).toBe('data:old')
  expect(pick(null)).toBe('data:old')
  // A new image read but not decoded yet: the old one stays until it can swap in one frame.
  expect(pick('data:new')).toBe('data:old')
  cache.markPainted('data:new')
  expect(pick('data:new')).toBe('data:new')
})

it('shows the monogram when the host says the project has no image, and a first image at once', () => {
  cache.rememberProjectIcon('b', 'p', 'data:old')
  expect(pick(null, { hasImage: false })).toBeNull()
  expect(pick('data:first', { project: 'q' })).toBe('data:first')
  expect(pick(null, { known: false, project: 'q' })).toBeNull()
})

it('tells listeners when an image decodes, once per image, and forgets the oldest past its limit', () => {
  const listener = vi.fn()
  const off = cache.subscribeProjectIcons(listener)
  const before = cache.projectIconsVersion()
  cache.markPainted('data:x')
  cache.markPainted('data:x')
  expect(listener).toHaveBeenCalledTimes(1)
  expect(cache.projectIconsVersion()).toBe(before + 1)
  off()
  for (let index = 0; index < 500; index++) cache.markPainted(`data:${index}`)
  expect(cache.isPainted('data:x')).toBe(false)
  expect(cache.isPainted('data:499')).toBe(true)
})
