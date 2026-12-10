import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrivalAnimation, backHistory, goBackOrHome, routeTitle } from '../src/runtime/navigation.ts'

test('back returns to the previous screen when navigation history exists', () => {
  const actions = []
  goBackOrHome({ canGoBack: () => true, back: () => actions.push('back'), replace: (path) => actions.push(path) })
  assert.deepEqual(actions, ['back'])
})
test('a direct link or dismissed stack returns home without an unhandled GO_BACK', () => {
  const actions = []
  let history = true
  const router = {
    canGoBack: () => history,
    back: () => {
      actions.push('back')
      history = false
    },
    replace: (path) => actions.push(path),
  }
  goBackOrHome(router)
  goBackOrHome(router)
  assert.deepEqual(actions, ['back', '/'])
})

test('the back menu lists earlier screens nearest first, with how far back each one is', () => {
  const titles = new Map([
    ['threads', 'Threads'],
    ['chat', 'Fix login'],
    ['explorer', 'Files'],
  ])
  const state = {
    index: 3,
    routes: [
      { key: 'tabs', state: { index: 0, routes: [{ key: 'threads-stack', state: { routes: [{ key: 'threads' }] } }] } },
      { key: 'chat' },
      { key: 'untitled' },
      { key: 'explorer' },
    ],
  }
  assert.deepEqual(backHistory(state, titles), [
    { label: 'Fix login', count: 2 },
    { label: 'Threads', count: 3 },
  ])
})
test('the first screen of a stack has no back menu', () => {
  assert.deepEqual(backHistory({ routes: [{ key: 'only' }] }, new Map([['only', 'Only']])), [])
})

test('a thread started from New thread opens in its place, while every other way into a thread keeps the transition', () => {
  assert.equal(arrivalAnimation('rise'), 'none')
  assert.equal(arrivalAnimation('shown'), 'none')
  assert.equal(arrivalAnimation(undefined), 'default')
  // A link with an unknown value is an ordinary visit.
  assert.equal(arrivalAnimation('later'), 'default')
})

test('the home screen is named in the held-back menu by the tab it shows', () => {
  const titles = new Map([
    ['work-key', 'Threads'],
    ['more-key', 'More'],
  ])
  const tabs = (index) => ({
    key: 'tabs-key',
    state: { index, routes: [{ key: 'work-key' }, { key: 'needs-key' }, { key: 'more-key' }] },
  })
  assert.equal(routeTitle(tabs(0), titles), 'Threads')
  assert.equal(routeTitle(tabs(2), titles), 'More')
  // A tab whose header has not drawn yet leaves the name empty rather than naming another tab.
  assert.equal(routeTitle(tabs(1), titles), '')
})
