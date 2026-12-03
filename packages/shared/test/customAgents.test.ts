import { expect, it } from 'vitest'
import {
  customAgentFor,
  customAgentGuide,
  customAgentList,
  interpretDraft,
  runWhenOf,
  type CustomAgent,
} from '../src/customAgents'

const agent = (name: string, patch: Partial<CustomAgent> = {}): CustomAgent => ({
  id: name,
  name,
  description: `${name} work`,
  instructions: 'Do it.',
  model: null,
  readOnly: true,
  updatedAt: 0,
  ...patch,
})

it('accepts a draft only with the fields a person can edit, and defaults to read-only', () => {
  expect(interpretDraft('Here: {"name":"Security Reviewer","description":"d","instructions":"i"}')).toEqual({
    name: 'security-reviewer',
    description: 'd',
    instructions: 'i',
    readOnly: true,
  })
  expect(interpretDraft('{"name":"x","description":"d","instructions":"i","readOnly":false}')?.readOnly).toBe(false)
  expect(interpretDraft('{"name":"x"}')).toBeNull()
  expect(interpretDraft('not json')).toBeNull()
})

it('finds a custom agent by type name, so it wins over a type rule of the same name', () => {
  const list = [agent('security-reviewer'), agent('Explore')]
  expect(customAgentFor(list, 'Security Reviewer')?.id).toBe('security-reviewer')
  expect(customAgentFor(list, 'explore')?.id).toBe('Explore')
  expect(customAgentFor(list, 'Plan')).toBeUndefined()
  expect(customAgentList(list)).toContain('security-reviewer: security-reviewer work')
  expect(customAgentList([])).toBe('')
})

it('tells the lead about the agents it starts itself, counting ones saved without a time to run', () => {
  const guide = customAgentGuide([
    agent('second-opinion'),
    agent('simplifier', { runWhen: 'decide' }),
    agent('test-writer', { runWhen: 'after-changes' }),
    agent('security-reviewer', { runWhen: 'before-ship' }),
  ])
  expect(guide).toContain('- second-opinion: second-opinion work')
  expect(guide).toContain('- simplifier: simplifier work')
  expect(guide).not.toContain('test-writer')
  expect(guide).not.toContain('security-reviewer')
  expect(customAgentGuide([agent('test-writer', { runWhen: 'after-changes' })])).toBe('')
  expect(runWhenOf(agent('old'))).toBe('decide')
})
