import { ServerResponse, type IncomingMessage } from 'node:http'
import { expect, it, vi } from 'vitest'
import { eventMessages, writeEvent } from '../src/remote/eventStream'

it('does not send a heartbeat after end, before close has detached the stream', () => {
  const response = new ServerResponse({ method: 'GET' } as IncomingMessage)
  const write = vi.spyOn(response, 'write')
  response.end()
  expect(response.destroyed).toBe(false)
  expect(writeEvent(response, ': ping\n\n')).toBe(false)
  expect(write).not.toHaveBeenCalled()
})

it('a failed transport write is contained', () => {
  const sink = {
    destroyed: false,
    writableLength: 0,
    write() {
      throw new Error('closed')
    },
    destroy: vi.fn(),
    end: vi.fn(),
  }
  expect(writeEvent(sink, ': ping\n\n')).toBe(false)
  expect(sink.destroy).toHaveBeenCalledOnce()
})

it('writes an event once, and once more without its large content only when it has any', () => {
  const event = (data: string) => ({
    kind: 'tool-result',
    toolUseId: 't',
    summary: 'Done',
    isError: false,
    content: [{ type: 'image', mimeType: 'image/png', data }],
  })
  const payload = (data: string) => ({ sessionId: 's', event: event(data), seq: 3, revision: 4 })
  const large = eventMessages('agent:event', payload('A'.repeat(20_000)))
  expect(large.message).toContain('A'.repeat(20_000))
  expect(large.later).not.toContain('AAAA')
  // The socket reads the channel from the start of the text.
  expect(large.later).toMatch(/^data: \{"channel":"agent:event","payload":\{"sessionId":"s"/)
  expect(large.later).toMatch(/\n\n$/)
  expect(eventMessages('agent:event', payload('A')).later).toBeUndefined()
  // With no place in its thread there is nothing to ask for later.
  expect(eventMessages('agent:event', { ...payload('A'.repeat(20_000)), seq: undefined }).later).toBeUndefined()
  expect(eventMessages('workspace:changed', payload('A'.repeat(20_000)))).toEqual({
    message: `data: ${JSON.stringify({ channel: 'workspace:changed', payload: payload('A'.repeat(20_000)) })}\n\n`,
  })
})

it('gives an event stream the whole event, never the shorter one as something else', () => {
  const write = vi.fn(() => true)
  const stream = { destroyed: false, writableLength: 0, write, destroy: vi.fn(), end: vi.fn() }
  expect(writeEvent(stream, 'data: whole\n\n', 'data: short\n\n')).toBe(true)
  expect(write.mock.calls).toEqual([['data: whole\n\n']])
})
