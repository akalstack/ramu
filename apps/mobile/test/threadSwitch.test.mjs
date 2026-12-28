import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { screensAbove, showInPlace } from '../src/runtime/navigation.ts'
import { readingPlaces } from '../src/runtime/readingPlaces.ts'

const at = (id) => ({ name: 'chat/[id]/index', params: { id } })

test('another thread takes the place of the one on screen, without what that one was opened with', () => {
  const calls = []
  showInPlace({ setParams: (params) => calls.push(params) }, 'a:next')
  assert.equal(calls.length, 1)
  const { id, ...rest } = calls[0]
  assert.equal(id, 'a:next')
  assert.ok(['approve', 'asks', 'view', 'details', 'threads'].every((key) => key in rest && rest[key] === undefined))
})

test('the project of an open thread is gone back to, wherever it is under it', () => {
  const routes = [{ name: '(tabs)' }, at('a:plan'), at('a:one'), at('a:two')]
  assert.equal(screensAbove({ index: 3, routes }, 'a:plan'), 2)
  // Opened from a notification: the project is not under it.
  assert.equal(screensAbove({ index: 1, routes: [{ name: '(tabs)' }, at('a:one')] }, 'a:plan'), 0)
  assert.equal(screensAbove({ index: 1, routes: [{ name: '(tabs)' }, at('a:plan')] }, 'a:plan'), 0)
})

test('a thread left above its end opens there again, once; one read at its end opens at its end', () => {
  const place = { row: 'r7', into: 40, turns: 20 }
  readingPlaces.leave('a:one', place)
  assert.deepEqual(readingPlaces.take('a:one'), place)
  assert.equal(readingPlaces.take('a:one'), null)
  readingPlaces.leave('a:one', place)
  readingPlaces.leave('a:one', null)
  assert.equal(readingPlaces.take('a:one'), null)
})

test('a link to the old page of a project’s threads opens them over the project', () => {
  const page = readFileSync(new URL('../src/app/chat/[id]/threads.tsx', import.meta.url), 'utf8')
  assert.match(page, /<Redirect href=\{\{ pathname: '\/chat\/\[id\]', params: \{ id, threads: '1' \} \}\} \/>/)
})
