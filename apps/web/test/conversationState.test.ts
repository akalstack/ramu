import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ConversationState } from '../src/chat/ConversationState'
import { failedFirstRead } from '../src/views/agent/lib/firstRead'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))

const render = (props: Parameters<typeof ConversationState>[0]) =>
  renderToStaticMarkup(createElement(ConversationState, props))

describe('ConversationState', () => {
  it('draws nothing once the conversation has rows', () => {
    expect(render({ state: 'ready', hostName: 'Studio' })).toBe('')
  })

  it('announces the load at once and never leaves the pane without a status', () => {
    const html = render({ state: 'loading', hostName: 'Studio' })
    expect(html).toContain('data-conversation-state="loading"')
    expect(html).toContain('role="status"')
    expect(html).toContain('Loading conversation')
  })

  it('keeps every state in the middle of the pane, so moving between them does not jump', () => {
    for (const state of ['loading', 'empty', 'offline', 'error'] as const)
      expect(render({ state, hostName: 'Studio' })).toMatch(
        /^<div[^>]*class="[^"]*flex-1[^"]*items-center justify-center/,
      )
  })

  it('says why the read failed, with Retry', () => {
    const html = render({ state: 'error', error: 'Permission denied', hostName: 'Studio', onRetry: () => {} })
    expect(html).toContain('role="alert"')
    expect(html).toContain('This conversation could not load')
    expect(html).toContain('Permission denied')
    expect(html).toContain('Retry')
  })

  it('says the host is away, without Retry, as it opens by itself', () => {
    const html = render({ state: 'offline', hostName: 'Studio', onRetry: () => {} })
    expect(html).toContain('Studio is not reachable')
    expect(html).toContain('This conversation opens by itself once the host is back.')
    expect(html).not.toContain('Retry')
  })

  it('says a conversation with nothing in it is empty', () => {
    expect(render({ state: 'empty', hostName: 'Studio' })).toContain('No messages yet')
  })
})

describe('failedFirstRead', () => {
  it('puts a failed read with nothing on screen in the pane, not only in a notice that goes', () => {
    expect(failedFirstRead({ away: false, held: false })).toBe('pane')
  })

  it('keeps held rows and tells the failure in a notice', () => {
    expect(failedFirstRead({ away: false, held: true })).toBe('notice')
  })

  it('waits for a host that is away, which reads again on reconnect', () => {
    expect(failedFirstRead({ away: true, held: false })).toBe('wait')
    expect(failedFirstRead({ away: true, held: true })).toBe('wait')
  })
})
