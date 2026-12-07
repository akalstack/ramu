import { expect, it } from 'vitest'
import { artifactLink, declaredCapabilities, parseArtifactLink, pendingGrants, summaryStats } from '../src/artifacts'

it('makes artifact links and reads them back, with or without a share token', () => {
  const link = { computerId: 'host a', artifactId: 'p-1', share: 'tok_en-123' }
  expect(artifactLink(link)).toBe('ramu://artifact/host%20a/p-1?share=tok_en-123')
  expect(parseArtifactLink(artifactLink(link))).toEqual(link)
  expect(parseArtifactLink(' ramu://artifact/h/p ')).toEqual({ computerId: 'h', artifactId: 'p' })
})

it('refuses anything that is not an artifact link', () => {
  for (const text of [
    'ramu://page/h/p',
    'ramu://artifact/h/../x',
    'ramu://artifact/h/p?share=short',
    'https://example.com/artifact/h/p',
    'ramu://artifact/%E0%A4%A/p',
  ])
    expect(parseArtifactLink(text), text).toBeNull()
})

it('shows the stat tiles a summary names, in its order, or the first three', () => {
  const stats = [
    { label: 'Unread', value: '12' },
    { label: 'Meetings today', value: '4' },
    { label: 'Waiting', value: '2' },
    { label: 'Sent', value: '9' },
  ]
  expect(summaryStats({}, stats).map((stat) => stat.label)).toEqual(['Unread', 'Meetings today', 'Waiting'])
  expect(summaryStats({ summary: { stats: ['sent', 'Unread', 'Missing'] } }, stats).map((stat) => stat.value)).toEqual([
    '9',
    '12',
  ])
})

it('asks for mail and calendar on first use, each answered per account', () => {
  const capabilities = { mail: { purpose: 'Inbox' }, calendar: { purpose: 'Day' } }
  expect(declaredCapabilities(capabilities)).toEqual(['mail', 'calendar'])
  expect(pendingGrants(capabilities, { mail: ['g1'] })).toEqual(['calendar'])
  expect(pendingGrants(capabilities, { mail: ['g1'], calendar: false })).toEqual([])
})
