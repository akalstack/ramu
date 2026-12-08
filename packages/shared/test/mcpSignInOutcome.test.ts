import { expect, it } from 'vitest'
import { mcpSignInOutcome } from '../src/mcp'

const status = (state: string) => ({
  servers: [
    { name: 'other', status: 'needs-auth' },
    { name: 'linear', status: state },
  ],
})

it('keeps a sign-in open while the server is signed out or connecting, and settles it on anything else', () => {
  expect(mcpSignInOutcome(status('needs-auth'), 'linear')).toBe('needs-auth')
  expect(mcpSignInOutcome(status('pending'), 'linear')).toBe('connecting')
  expect(mcpSignInOutcome(status('connecting'), 'linear')).toBe('connecting')
  expect(mcpSignInOutcome(status('connected'), 'linear')).toBe('done')
  expect(mcpSignInOutcome(status('failed'), 'linear')).toBe('done')
  expect(mcpSignInOutcome({ servers: [] }, 'linear')).toBe('done')
  expect(mcpSignInOutcome(undefined, 'linear')).toBe('done')
})
