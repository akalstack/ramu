import { describe, expect, it } from 'vitest'
import { newChatHost } from '../src/chat/newChatHost'

const HOSTS = ['mac', 'mini', 'server']
type Input = Parameters<typeof newChatHost>[0]
/** Every host online with chats on, on the Mac, with the mini used last, unless a test says otherwise. */
const where = ({
  offline = [],
  chats = {},
  ...own
}: Partial<Input> & { offline?: string[]; chats?: Record<string, boolean | undefined> } = {}) =>
  newChatHost({
    hosts: HOSTS,
    online: (host) => !offline.includes(host),
    inAppOn: (host) => (host in chats ? chats[host] : true),
    remembered: 'mini',
    here: 'mac',
    ...own,
  })

describe('newChatHost', () => {
  it('opens on the host the action asked for, over the remembered one', () => {
    expect(where({ asked: 'server' })).toEqual({ host: 'server', missed: null, standIn: false })
  })
  it('opens on the host last used for a new chat, wherever the person is', () => {
    expect(where()).toEqual({ host: 'mini', missed: null, standIn: false })
    expect(where({ here: 'server' })?.host).toBe('mini')
  })
  it('opens where the person is without a memory, then on the first host that can', () => {
    expect(where({ remembered: null })).toEqual({ host: 'mac', missed: null, standIn: false })
    expect(where({ remembered: null, chats: { mac: false } })).toEqual({ host: 'mini', missed: null, standIn: false })
  })
  it('stands in for a remembered host that is away or has chats off, and goes back to it', () => {
    const away = { host: 'mac', missed: 'mini', standIn: true }
    expect(where({ offline: ['mini'] })).toEqual(away)
    expect(where({ chats: { mini: false } })).toEqual(away)
    expect(where()?.host).toBe('mini')
  })
  it('falls from a host asked for that cannot take one to the remembered one', () => {
    expect(where({ asked: 'server', offline: ['server'] })).toEqual({ host: 'mini', missed: 'server', standIn: false })
  })
  it('stays with a chat already begun, unless another host is asked for', () => {
    expect(where({ begun: 'server' })).toEqual({ host: 'server', missed: null, standIn: false })
    expect(where({ begun: 'server', asked: 'mac' })?.host).toBe('mac')
  })
  it('never uses a host that was removed', () => {
    expect(where({ hosts: ['mac', 'server'] })).toEqual({ host: 'mac', missed: null, standIn: false })
    expect(where({ hosts: ['mac'], asked: 'mini', begun: 'server' })?.host).toBe('mac')
  })
  it('trusts the remembered host while its settings are read, but no other', () => {
    expect(where({ chats: { mini: undefined } })?.host).toBe('mini')
    expect(where({ remembered: null, chats: { mac: undefined } })?.host).toBe('mini')
  })
  it('still offers a host that keeps chats when none is online, and none while no host keeps them', () => {
    expect(where({ offline: HOSTS })?.host).toBe('mac')
    expect(where({ offline: HOSTS, chats: { mac: undefined } })?.host).toBe('mini')
    expect(where({ chats: { mac: false, mini: false, server: false } })).toBeNull()
  })
})
