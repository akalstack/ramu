import { expect, it } from 'vitest'
import { canReviewAccess, omissionsLine } from '../src/views/agent/setupOmissions'

it('names what a switch left behind and offers access review only for shared connections', () => {
  expect(omissionsLine(undefined)).toBeNull()
  expect(omissionsLine([])).toBeNull()
  const line = omissionsLine([{ kind: 'mcp-connector', name: 'Atlassian', status: 'approval-needed' }])
  expect(line).toContain('Atlassian')
  expect(canReviewAccess([{ kind: 'mcp-connector', name: 'Atlassian', status: 'approval-needed' }])).toBe(true)
  expect(canReviewAccess([{ kind: 'rule', name: 'Rules', status: 'too-large' }])).toBe(false)
})

it('words the same omissions for a resume differently from a switch', () => {
  const omissions = [{ kind: 'mcp-connector' as const, name: 'Atlassian', status: 'sign-in-required' as const }]
  expect(omissionsLine(omissions, 'resume')).toContain('resuming')
  expect(omissionsLine(omissions, 'switch')).toContain('switch')
})

it('names each reason once, and ignores connections that were only waiting to be checked', () => {
  const connection = (name: string, status: 'approval-needed' | 'not-checked') => ({
    kind: 'mcp-connector' as const,
    name,
    status,
  })
  const waiting = [connection('gmail', 'not-checked'), connection('google-drive', 'not-checked')]
  expect(omissionsLine(waiting, 'resume')).toBeNull()
  expect(canReviewAccess(waiting)).toBe(false)
  const line = omissionsLine(
    [connection('gmail', 'approval-needed'), connection('google-drive', 'approval-needed'), ...waiting],
    'resume',
  )
  expect(line).toContain('gmail, google-drive: ')
  expect(line?.match(/gmail/g)).toHaveLength(1)
})
