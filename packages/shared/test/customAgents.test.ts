import { expect, it } from 'vitest'
import { interpretDraft } from '../src/customAgents'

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
