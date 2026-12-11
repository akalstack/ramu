import { expect, it } from 'vitest'
import { isConnectionError } from '../src/providers/connectionError'

it('reads a dropped connection or a briefly unavailable service as the connection', () => {
  for (const text of [
    'fetch failed',
    'read ECONNRESET',
    'getaddrinfo ENOTFOUND api.anthropic.com',
    'socket hang up',
    'API Error: Connection error.',
    'API Error: 529 {"type":"error","error":{"type":"overloaded_error"}}',
    'Request timed out.',
    'stream disconnected: network error',
  ])
    expect(isConnectionError(new Error(text)), text).toBe(true)
  expect(isConnectionError(Object.assign(new Error('boom'), { code: 'EAI_AGAIN' }))).toBe(true)
})

it('leaves errors that need the person or another request alone', () => {
  for (const text of [
    'Invalid API key',
    'Not logged in · Please run /login',
    'API Error: 401 authentication_error',
    'prompt is too long: 210000 tokens',
    'The agent stopped',
    'ENOENT: no such file',
  ])
    expect(isConnectionError(new Error(text)), text).toBe(false)
})
