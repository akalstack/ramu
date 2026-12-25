import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('/packages/shared/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { reportPlacesOf } = await import('../src/runtime/reportPlaces.ts')

const started = { kind: 'threads', id: 'start', threads: [{ taskId: 't', title: 'Fix it', projectName: 'Web' }] }
const report = (id) => ({
  kind: 'user',
  id,
  text: '',
  at: 5,
  from: { kind: 'thread-report', taskId: 't', title: 'Fix it', outcome: 'completed' },
})

test('a report lands on the row that started its thread, also when that row is folded into a summary', () => {
  for (const first of [started, { kind: 'summary', id: 'fold', items: [started] }]) {
    const places = reportPlacesOf([first, report('r')])
    const news = [...places.rows.get('start').values()]
    assert.equal(news.length, 1)
    assert.equal(news[0].report.taskId, 't')
    assert.equal(news[0].at, 5)
    assert.deepEqual(places.left.get('r'), [])
  }
})

test('a report that arrives after the person wrote again stays where it arrived', () => {
  const person = { kind: 'user', id: 'me', text: 'And now?', at: 4 }
  const places = reportPlacesOf([started, person, report('r')])
  // A message that is not listed draws all of its reports.
  assert.equal(places.left.has('r'), false)
  assert.equal(places.rows.size, 0)
})

test('a thread marked done says so on its card, and once the person wrote again on a small line further down', () => {
  const done = { kind: 'note', id: 'd', title: 'Done', thread: { kind: 'thread-done', taskId: 't', title: 'Fix it' } }
  const near = reportPlacesOf([started, done])
  assert.equal(near.rows.get('start').get(':t').note, 'd')
  assert.ok(near.asked.has('d'))
  const person = { kind: 'user', id: 'me', text: 'And now?', at: 4 }
  const far = reportPlacesOf([started, person, report('r'), done])
  assert.deepEqual([...far.later.get('r')], [':t'])
  assert.equal(far.rows.get('r').get(':t').note, 'd')
})
