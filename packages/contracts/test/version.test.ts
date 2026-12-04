import { describe, expect, it } from 'vitest'
import { OLDER_HOST_METHODS, PROTOCOL_VERSION, decodeSocketFrame, protocolMatch } from '../src'

describe('protocol versions', () => {
  it('tells an older host, a newer host and a matching one apart', () => {
    expect(protocolMatch(PROTOCOL_VERSION)).toBe('same')
    expect(protocolMatch(PROTOCOL_VERSION - 1)).toBe('older-host')
    expect(protocolMatch(PROTOCOL_VERSION + 1)).toBe('newer-host')
  })

  it('takes a host that names no protocol, or a malformed one, as older', () => {
    for (const value of [undefined, null, '2', 1.5, Number.NaN]) expect(protocolMatch(value)).toBe('older-host')
  })

  it('lets an older host be read and updated, and nothing else', () => {
    for (const method of ['background.status', 'updates.status', 'updates.apply'])
      expect(OLDER_HOST_METHODS.has(method)).toBe(true)
    for (const method of ['agent.send', 'providers.update', 'settings.app.set'])
      expect(OLDER_HOST_METHODS.has(method)).toBe(false)
  })

  it('keeps the host protocol on a ready frame and accepts one without it', () => {
    expect(decodeSocketFrame('{"t":"ready","epoch":"e","protocol":2}', 'server')).toEqual({
      t: 'ready',
      epoch: 'e',
      protocol: 2,
    })
    expect(decodeSocketFrame('{"t":"ready","epoch":"e"}', 'server')).toEqual({ t: 'ready', epoch: 'e' })
  })
})
