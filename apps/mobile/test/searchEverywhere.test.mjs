import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fileSearchThread,
  findPlaces as findIn,
  findPullRequests,
  findSettings as settingsIn,
  foundFiles,
} from '../src/runtime/searchEverywhere.ts'
import { SEARCH_PLACES } from '../src/runtime/places.ts'
import { settingsHref } from '../src/runtime/settingsModel.ts'

const findPlaces = (query, say) => findIn(SEARCH_PLACES, query, say)
const findSettings = (query, say) => settingsIn(query, say, settingsHref)

const english = (text) => text
const indonesian = (text) => ({ 'Usage and limits': 'Pemakaian dan batas', Settings: 'Pengaturan' })[text] ?? text

test('Search finds places by name in the person’s language or in English, once two letters are typed', () => {
  assert.deepEqual(findPlaces('u', english), [])
  assert.equal(findPlaces('usage', english)[0].pathname, '/usage')
  assert.equal(findPlaces('pemakaian', indonesian)[0].pathname, '/usage')
  assert.equal(findPlaces('usage', indonesian)[0].pathname, '/usage')
  assert.equal(findPlaces('new thread', english)[0].pathname, '/new')
  for (const query of ['chat', 'archived threads'])
    assert.ok(
      findPlaces(query, english).some((place) => place.pathname === '/archived'),
      query,
    )
})

test('Search finds a setting and opens its page with the row lit up', () => {
  const [first] = findSettings('simulator', english)
  assert.ok(first)
  assert.equal(first.href.pathname, '/settings/[section]')
  assert.equal(first.href.params.target, first.title)
  assert.deepEqual(findSettings('s', english), [])
})

test('Search finds pull requests by title, number or repository', () => {
  const row = (number, title, repoName) => ({
    host: 'a',
    pr: { number, title, author: 'ana', headBranch: 'feat', baseBranch: 'main', labels: [], requestedReviewers: [] },
    projectName: 'Shop',
    repoName,
    service: 'gitlab',
  })
  const rows = [row(12, 'Fix checkout totals', 'shop/web'), row(40, 'Add invoices', 'shop/api')]
  assert.deepEqual(
    findPullRequests(rows, 'checkout').map((entry) => entry.pr.number),
    [12],
  )
  assert.deepEqual(
    findPullRequests(rows, '#40').map((entry) => entry.pr.number),
    [40],
  )
  assert.deepEqual(
    findPullRequests(rows, 'shop').map((entry) => entry.pr.number),
    [12, 40],
  )
  assert.deepEqual(findPullRequests(rows, 'x'), [])
})

test('looks for files in the thread worked in last, on a computer that answers', () => {
  const chats = [
    { id: 'a', computerId: 'mac', status: 'idle', lastActiveAt: 5 },
    { id: 'b', computerId: 'mac', status: 'archived', lastActiveAt: 9 },
    { id: 'c', computerId: 'pc', status: 'running', lastActiveAt: 8 },
    { id: 'd', computerId: 'mac', status: 'idle', pending: true, lastActiveAt: 7 },
  ]
  assert.equal(fileSearchThread(chats, new Set(['mac']))?.id, 'a')
  assert.equal(fileSearchThread(chats, new Set(['mac', 'pc']))?.id, 'c')
  assert.equal(fileSearchThread(chats, new Set()), undefined)
})

test('finds files by name before folder, shortest path first', () => {
  const files = [
    { repoId: 'r', path: 'src/store/index.ts' },
    { repoId: 'r', path: 'docs/store.md' },
    { repoId: 'r', path: 'src/app/storefront.tsx' },
    { repoId: 'r', path: 'README.md' },
  ]
  assert.deepEqual(
    foundFiles(files, 'store').map((file) => [file.name, file.folder]),
    [
      ['store.md', 'docs'],
      ['storefront.tsx', 'src/app'],
      ['index.ts', 'src/store'],
    ],
  )
  assert.deepEqual(foundFiles(files, 's'), [])
})
