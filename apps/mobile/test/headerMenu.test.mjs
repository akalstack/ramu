import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nativeMenu } from '../src/runtime/headerMenu.ts'

test('rows without a section stay flat and run by id, even with the same label', () => {
  const calls = []
  const menu = nativeMenu([
    { label: 'Open', onPress: () => calls.push('first') },
    { label: 'Open', onPress: () => calls.push('second'), icon: 'folder' },
  ])
  assert.deepEqual(
    menu.actions.map((a) => [a.title, a.image]),
    [
      ['Open', undefined],
      ['Open', 'folder'],
    ],
  )
  menu.run(menu.actions[1].id)
  assert.deepEqual(calls, ['second'])
  menu.run('missing')
  assert.deepEqual(calls, ['second'])
})

test('consecutive rows of one section are one inline group; the next section starts another', () => {
  const menu = nativeMenu([
    { label: 'a', onPress() {}, section: 'x' },
    { label: 'b', onPress() {}, section: 'x' },
    { label: 'c', onPress() {}, section: 'y' },
  ])
  assert.equal(menu.actions.length, 2)
  assert.ok(menu.actions.every((g) => g.displayInline))
  assert.deepEqual(
    menu.actions.map((g) => g.subactions.map((a) => a.title)),
    [['a', 'b'], ['c']],
  )
})

test('a submenu collects its consecutive rows under one row and keeps the others beside it', () => {
  const menu = nativeMenu([
    { label: 'Tools', onPress() {}, section: 's', submenu: { title: 'More', icon: 'ellipsis' } },
    { label: 'Usage', onPress() {}, section: 's', submenu: { title: 'More' } },
    { label: 'Rename', onPress() {}, section: 's' },
  ])
  const group = menu.actions[0].subactions
  assert.equal(group.length, 2)
  assert.equal(group[0].title, 'More')
  assert.equal(group[0].image, 'ellipsis')
  assert.deepEqual(
    group[0].subactions.map((a) => a.title),
    ['Tools', 'Usage'],
  )
  assert.equal(group[1].title, 'Rename')
})

test('destructive and disabled become attributes, and a non-symbol icon is dropped', () => {
  const [a, b] = nativeMenu([
    { label: 'Delete', onPress() {}, destructive: true, icon: { uri: 'x' } },
    { label: 'Wait', onPress() {}, disabled: true },
  ]).actions
  assert.deepEqual(a.attributes, { destructive: true })
  assert.equal(a.image, undefined)
  assert.deepEqual(b.attributes, { disabled: true })
})

test('a row picked inside a group and inside a submenu runs its own action', () => {
  const calls = []
  const menu = nativeMenu([
    { label: 'In', onPress: () => calls.push('in'), section: 's', submenu: { title: 'Sub' } },
    { label: 'Out', onPress: () => calls.push('out'), section: 's' },
  ])
  const group = menu.actions[0].subactions
  menu.run(group[0].subactions[0].id)
  menu.run(group[1].id)
  assert.deepEqual(calls, ['in', 'out'])
})
