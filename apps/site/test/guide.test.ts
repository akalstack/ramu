import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentAt, linksAt } from '../src/lib/guide.ts'

const REPO = 'https://github.com/akalstack/ramu'

test('a guide link opens the guide of the released version', () => {
  assert.equal(documentAt('1.2.2', 'docs/guide/install.md#linux'), `${REPO}/blob/v1.2.2/docs/guide/install.md#linux`)
})

test('links in a docs page move from main to the released version, with their anchors', () => {
  const page = (ref: string) =>
    `<a href="${REPO}/blob/${ref}/docs/guide/goals.md">Goals</a> <a href="${REPO}/blob/${ref}/docs/security-model.md#remote-access">x</a> <a href="${REPO}/blob/${ref}/apps/mobile/README.md">y</a>`
  assert.equal(linksAt('1.2.2', page('main')), page('v1.2.2'))
})

test('links about the repository itself, another repository or a page of the site stay as they are', () => {
  const page = `<a href="${REPO}/blob/main/CONTRIBUTING.md">a</a> <a href="${REPO}-plugins/blob/main/docs/x.md">b</a> <a href="/docs/phone">c</a>`
  assert.equal(linksAt('1.2.2', page), page)
})
