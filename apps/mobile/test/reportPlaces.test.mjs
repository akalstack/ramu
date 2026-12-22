import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportPlacesOf } from '../src/runtime/reportPlaces.ts'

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
  assert.equal(places.left.get('r').length, 1)
  assert.equal(places.rows.get('start')?.size ?? 0, 0)
})
