import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { headersFor, pageProblems } from './browser-page.mjs'

const sum = (text) => createHash('sha256').update(text).digest('hex')
const files = {
  'index.html': '<page>',
  'start.js': 'start()',
  '_expo/static/a b.js': 'part()',
  'frame.html': '<frame>',
}
const list = JSON.stringify({
  version: '1.1.0',
  files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sum(v)])),
})

/** The page as a server would send it, with `change` made to it. */
const server =
  (change = {}) =>
  async (url) => {
    const path = decodeURIComponent(url.pathname)
    const text = path === '/build.json' ? list : (files[path.slice(1)] ?? files['index.html'])
    const headers = headersFor(url.pathname)
    for (const name of change.without ?? []) headers.delete(name)
    return new Response(change[path] ?? text, { status: change.status ?? 200, headers: Object.fromEntries(headers) })
  }

test('the published page passes only as this build, unchanged and with its policy', async () => {
  const built = mkdtempSync(join(tmpdir(), 'ramu-page-'))
  try {
    writeFileSync(join(built, 'build.json'), list)
    const check = (change) => pageProblems('https://app.example', built, server(change))
    assert.deepEqual(await check(), [])
    assert.match((await check({ '/_expo/static/a b.js': 'other()' })).join(), /a%20b\.js is not the published build/)
    assert.match((await check({ '/pair': '<page><script>' })).join(), /\/pair is not/)
    assert.match(
      (await check({ without: ['content-security-policy'] })).join(),
      /without the expected content-security/,
    )
    assert.match((await check({ status: 404 })).join(), /cannot be checked/)
    writeFileSync(join(built, 'build.json'), list.replace('1.1.0', '1.2.0'))
    assert.match((await check()).join(), /serves another build \(Ramu 1\.1\.0\)/)
  } finally {
    rmSync(built, { recursive: true })
  }
})

test('the frame content runs in keeps its own policy, and only built parts are kept by browsers', () => {
  assert.match(headersFor('/frame.html').get('content-security-policy'), /^sandbox allow-scripts;/)
  assert.match(headersFor('/').get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal(headersFor('/').get('cache-control'), 'no-cache, no-transform')
  assert.match(headersFor('/_expo/static/x.js').get('cache-control'), /immutable/)
})
