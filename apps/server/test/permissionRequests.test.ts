import { expect, it } from 'vitest'
import { DECLINED_MS, PermissionRequests } from '../src/remote/permissionRequests'

it('tells the host every time a request arrives or is answered, so the person there sees it at once', () => {
  const seen: number[] = []
  const requests = new PermissionRequests(Date.now, (list) => seen.push(list.length))
  const phone = { id: 'p', name: 'iPhone' } as Parameters<PermissionRequests['ask']>[0]
  requests.ask(phone, 'computer')
  requests.ask(phone, 'terminal')
  const [first] = requests.list()
  requests.take(first!.id)
  // An id already answered changes nothing and tells no one.
  requests.take(first!.id)
  expect(seen).toEqual([1, 2, 1])
})

it('keeps a device from asking again for a while after the person says no', () => {
  let now = 1_000
  const requests = new PermissionRequests(() => now)
  const phone = { id: 'p', name: 'iPhone' } as Parameters<PermissionRequests['ask']>[0]
  requests.ask(phone, 'terminal')
  requests.take(requests.list()[0]!.id)
  requests.decline('p', 'terminal')
  expect(requests.declinedUntil('p', 'terminal')).toBe(now + DECLINED_MS)
  requests.ask(phone, 'terminal')
  expect(requests.list()).toEqual([])
  // Other permissions are not held back.
  requests.ask(phone, 'browser')
  expect(requests.pendingFor('p')).toEqual(['browser'])
  now += DECLINED_MS + 1
  expect(requests.declinedUntil('p', 'terminal')).toBeNull()
  requests.ask(phone, 'terminal')
  // The browser request lapsed unanswered meanwhile; asking for Terminals works again.
  expect(requests.pendingFor('p')).toEqual(['terminal'])
})
