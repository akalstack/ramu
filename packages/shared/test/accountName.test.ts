import { expect, it } from 'vitest'
import { accountName, maskEmail, type ProviderConfiguration } from '../src/providers/providers'

const config: ProviderConfiguration = {
  'claude-code': { binary: '', accounts: [{ id: 'a1', name: 'Work' }, { id: 'b2' }, { id: 'c3' }] },
}
const say = (text: string, values?: Record<string, string | number>) => text.replace('{0}', String(values?.['0'] ?? ''))

it('names a login by its label, then its email, then its place, never by its id', () => {
  expect(accountName(config, 'claude-code', 'a1', { email: 'me@work.com' }, say)).toBe('Work')
  expect(accountName(config, 'claude-code', 'b2', { email: 'me@home.com' }, say)).toBe('me@home.com')
  expect(accountName(config, 'claude-code', 'c3', undefined, say)).toBe('Login 4')
  expect(accountName(config, 'claude-code', 'default', undefined, say)).toBe('Main login')
  expect(accountName(config, 'antigravity', 'default', undefined, say)).toBe('Main login')
})

it('marks a login that runs on an API key', () => {
  expect(accountName(config, 'claude-code', 'c3', { apiKey: true }, say)).toBe('API key 4')
  expect(accountName(config, 'claude-code', 'b2', { email: 'me@home.com', apiKey: true }, say)).toBe(
    'me@home.com · API key',
  )
})

it('keeps a custom name and masks emails when they are hidden, so logins still tell apart', () => {
  expect(accountName(config, 'claude-code', 'a1', { email: 'me@work.com' }, say, false)).toBe('Work')
  expect(accountName(config, 'claude-code', 'b2', { email: 'me@home.com' }, say, false)).toBe('m•••@h•••.com')
  expect(accountName(config, 'claude-code', 'default', { email: 'me@x.com', apiKey: true }, say, false)).toBe(
    'm•••@x•••.com · API key',
  )
  expect(accountName(config, 'claude-code', 'b2', undefined, say, false)).toBe('Login 3')
  expect(maskEmail('someone@mail.example.co')).toBe('s•••@m•••.co')
})
