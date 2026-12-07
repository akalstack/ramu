import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const app = new URL('../src/app/', import.meta.url)
const has = (path) => existsSync(new URL(path, app))
const source = (path) => readFileSync(new URL(path, app), 'utf8')

test('the top level is the four places the desktop has: Chat, Work, Needs you and Settings', () => {
  const triggers = [...source('(tabs)/_layout.tsx').matchAll(/Trigger name="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(triggers, ['(ramu)', 'work', 'needs-you', 'settings'])
  for (const name of triggers) {
    assert.ok(has(`(tabs)/${name}/_layout.tsx`), `${name} layout`)
    assert.ok(has(`(tabs)/${name}/index.tsx`), `${name} screen`)
  }
})

test('the first tab is named Chat and carries Ramu’s r. mark, on the (ramu) route links already use', () => {
  const layout = source('(tabs)/_layout.tsx')
  assert.match(layout, /Trigger name="\(ramu\)">[\s\S]*?Label>\{say\('Chat'\)\}</)
  assert.ok(!layout.includes('bubble.left'), 'no speech bubble')
  for (const name of ['chat', 'chat-selected'])
    for (const scale of ['', '@2x', '@3x'])
      assert.ok(existsSync(new URL(`../assets/tabs/${name}${scale}.png`, import.meta.url)), `${name}${scale}`)
})

test('the places 2.0 folds into Work and Ramu have no tabs or routes of their own', () => {
  for (const gone of ['(threads)', 'pulls', 'artifacts', 'compose']) assert.ok(!has(`(tabs)/${gone}`), gone)
  assert.ok(!has('routines/index.tsx'), 'routines are Work → Routines')
  assert.ok(!has('computers.tsx'), 'hosts are Settings → Paired computers')
  assert.ok(!has('settings/index.tsx') && !has('settings/_layout.tsx'), 'the settings menu is its tab')
})

test('the root stack names only routes that exist', () => {
  const names = [...source('_layout.tsx').matchAll(/Stack\.Screen name="([^"]+)"/g)].map((m) => m[1])
  assert.ok(names.includes('(tabs)'))
  for (const name of names) {
    const found = has(`${name}.tsx`) || has(`${name}/index.tsx`) || has(`${name}/_layout.tsx`)
    assert.ok(found, `${name} has a route file`)
  }
})

test('Ramu is the root route, so the app opens on its chat and "/" goes there', () => {
  assert.ok(has('(tabs)/(ramu)/index.tsx'))
  assert.ok(!has('index.tsx'), 'no second root route')
})

test('the routine, pull request and settings section screens are where their links point', () => {
  assert.ok(has('routine-edit.tsx'))
  assert.ok(has('routines/[id].tsx'))
  assert.ok(has('pull-request.tsx'))
  assert.ok(has('settings/[section].tsx'))
  assert.ok(has('search.tsx'))
})

test('New thread is an action in Work → Threads, not a tab', () => {
  assert.ok(has('new.tsx'))
  assert.ok(!source('(tabs)/_layout.tsx').includes('prominent'))
})

test('ramu://artifact links open the artifact screen', () => {
  assert.ok(has('artifact/[computer]/[id].tsx'))
  assert.ok(!has('page/[computer]/[id].tsx'))
})
