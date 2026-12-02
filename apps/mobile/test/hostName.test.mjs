import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followedName } from '../src/runtime/hostName.ts'

test('a host not renamed on the phone takes the name it reports on every connection', () => {
  assert.deepEqual(followedName({ name: 'ip-172-31-5-9', named: false, address: 'https://a.example' }, 'Build box'), {
    name: 'Build box',
  })
  assert.deepEqual(followedName({ name: 'Build box', named: false, address: 'https://a.example' }, 'Build box'), {})
})

test('a name the person gave on the phone stays', () => {
  assert.deepEqual(followedName({ name: 'Mine', named: true, address: 'https://a.example' }, 'Build box'), {})
})

test('older saves follow the host when they carried a placeholder or a name the host went by', () => {
  assert.deepEqual(followedName({ name: '10.0.0.5', auto: true, address: 'http://10.0.0.5:7788' }, 'Studio'), {
    name: 'Studio',
    named: false,
  })
  assert.deepEqual(followedName({ name: 'studio', auto: false, address: 'https://a.example' }, 'studio'), {
    named: false,
  })
  assert.deepEqual(followedName({ name: 'My server', auto: false, address: 'https://a.example' }, 'Build box'), {
    named: true,
  })
  // A host that has not said its name leaves the save as it is.
  assert.deepEqual(followedName({ name: 'My server', address: 'https://a.example' }, undefined), {})
})
