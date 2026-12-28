import { expect, it } from 'vitest'
import type { Computer } from '@ramu/shared/types'
import { addedHost } from '../src/settings/access/addedHost'

const host = (id: string, more: Partial<Computer> = {}) =>
  ({ id, name: id, local: false, url: null, ...more }) as Computer
const here = host('here', { local: true })
const server = host('server', { url: 'http://10.0.0.7:7788' })

it('finds the host that was not listed before', () => {
  const box = host('box', { ssh: 'me@box' })
  expect(addedHost([here, server], [here, box, server], 'me@box')).toBe(box)
})

it('finds a saved host added again by its SSH name or address', () => {
  const box = host('box', { ssh: 'me@box' })
  expect(addedHost([here, server, box], [here, server, box], 'me@box')).toBe(box)
  expect(addedHost([here, server, box], [here, server, box], server.url!)).toBe(server)
})

it('chooses none when the list does not say which it was', () => {
  expect(addedHost([here, server], [here, server], 'me@box')).toBeUndefined()
})
