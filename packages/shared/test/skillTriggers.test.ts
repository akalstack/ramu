import { expect, it } from 'vitest'
import { hasSkillTrigger } from '../src/skillTriggers'

it('accepts descriptions that say when to use the skill', () => {
  for (const description of [
    'Use when cutting, re-cutting or publishing a Ramu desktop beta.',
    'Use for freeing disk space on the Mac.',
    'When reviewing an albea-hr backend PR without node_modules.',
    'Before merging a branch that touches migrations.',
    'Reviews and posts findings for a Bitbucket pull request. Triggered by review PR / re-review PR.',
    'Checks the release notes. Use it when a beta is cut.',
  ])
    expect(hasSkillTrigger(description), description).toBe(true)
})

it('flags descriptions that only say what the skill does', () => {
  for (const description of [
    'Reviews a change for security problems before it ships.',
    'Adds or updates focused tests for a change.',
    'Release checklist',
    'Useful steps for releases.',
  ])
    expect(hasSkillTrigger(description), description).toBe(false)
})
