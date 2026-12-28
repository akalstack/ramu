import { expect, it } from 'vitest'
import { offersImport, recentAddress, recentPages } from '../src/browserStart'
import type { BrowserImportSource } from '../src/types/browser'

const tab = (url: string, more: { profileId?: string; title?: string } = {}) => ({ url, profileId: 'default', ...more })

it('lists the pages closed last first, each once, six at most', () => {
  const closed = Array.from({ length: 9 }, (_, at) => tab(`https://site${at}.test/page`, { title: `Page ${at}` }))
  const pages = recentPages([...closed, tab('https://site3.test/page?again=1', { title: 'Page 3 again' })])
  expect(pages.map((page) => page.title)).toEqual(['Page 3 again', 'Page 8', 'Page 7', 'Page 6', 'Page 5', 'Page 4'])
  expect(recentPages([])).toEqual([])
})

it('keeps what an address can hide out of Recent', () => {
  expect(recentAddress('https://www.shop.test/cart?session=abc#token=def')).toEqual({
    url: 'https://www.shop.test/cart',
    site: 'shop.test',
  })
  expect(recentAddress('http://localhost:3000/')).toMatchObject({ site: 'localhost:3000' })
  for (const secret of [
    'https://user:pass@shop.test/',
    'https://accounts.google.com/v3/pick',
    'https://shop.test/login',
    'https://shop.test/users/sign_in',
    'https://shop.test/oauth2/callback?code=1',
    'https://shop.test/auth/github',
    'https://shop.test/reset/now',
    'https://shop.test/i/9f8e7d6c5b4a39281706f5e4d3c2b1a0',
    'https://shop.test/join/3f2504e0-4f89-11d3-9a0c-0305e82c3301',
    'file:///etc/passwd',
    'about:blank',
    'not an address',
  ])
    expect(recentAddress(secret), secret).toBeNull()
  // Ordinary words and long names stay.
  expect(recentAddress('https://docs.test/how-to-build-a-2026-app-with-react')).not.toBeNull()
  expect(recentAddress('https://blog.test/authors/ana')).not.toBeNull()
})

it('has nothing from the Temporary profile, and names an untitled page by its site', () => {
  expect(recentPages([tab('https://a.test/', { profileId: 'temporary' }), tab('https://b.test/x')])).toEqual([
    { url: 'https://b.test/x', site: 'b.test', title: 'b.test', profileId: 'default' },
  ])
})

it('offers an import only with a browser to copy from, until one was made or turned down', () => {
  const source = (installed: boolean, supported: boolean): BrowserImportSource => ({
    id: 'chrome',
    name: 'Chrome',
    installed,
    supported,
  })
  expect(offersImport([source(true, true)], [{}], false)).toBe(true)
  expect(offersImport([source(true, true)], [{}], true)).toBe(false)
  expect(offersImport([source(true, true)], [{}, { importedAt: 5 }], false)).toBe(false)
  // Only installed where it cannot be read, or not installed.
  expect(offersImport([source(true, false), source(false, true)], [{}], false)).toBe(false)
})
