import { describe, expect, it } from 'vitest'
import { conversationLoad } from '../src/chat/conversationLoad'

const state = (over: Partial<Parameters<typeof conversationLoad>[0]> = {}) =>
  conversationLoad({ shown: false, loading: false, offline: false, error: false, ...over })

describe('conversationLoad', () => {
  it('shows held rows at once, whatever the host is doing', () => {
    expect(state({ shown: true, loading: true })).toBe('ready')
    expect(state({ shown: true, offline: true, error: true })).toBe('ready')
  })

  it('is loading, never blank, while the first read is on its way or the host is connecting', () => {
    expect(state({ loading: true })).toBe('loading')
    expect(state({ connecting: true })).toBe('loading')
    // A read that failed as the connection dropped reads again once it is back.
    expect(state({ connecting: true, error: true })).toBe('loading')
  })

  it('says the host is away before any error the dropped connection caused', () => {
    expect(state({ offline: true, loading: true })).toBe('offline')
    expect(state({ offline: true, error: true })).toBe('offline')
  })

  it('says the read failed once it has, instead of staying on the loading state', () => {
    expect(state({ error: true })).toBe('error')
    expect(state({ error: true, loading: true })).toBe('error')
  })

  it('is empty only once a read finished with nothing in it', () => {
    expect(state()).toBe('empty')
  })
})
