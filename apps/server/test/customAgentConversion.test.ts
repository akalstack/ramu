import { expect, it } from 'vitest'
import type { AppPreferences, ManagedSkill } from '@ramu/shared/types'
import { convertCustomAgents } from '../src/agent/customAgentConversion'
import { READ_ONLY_SKILL_NOTE } from '../src/plugins/folder'

const SECOND_OPINION = {
  name: 'second-opinion',
  description: 'Gives an independent second look at a plan or a change.',
  instructions:
    'Give an independent second opinion on the current plan or the latest changes. Look for wrong assumptions, missed cases, simpler approaches and anything that could break for people using it. Lead with what you would change and why, then what looks right. Do not repeat what the lead already said.',
  model: null,
  readOnly: true,
}
const SIMPLIFIER = {
  name: 'simplifier',
  description: 'Finds ways to make a change smaller and simpler.',
  instructions:
    'Read the latest changes and point out what could be simpler: duplicated code, abstractions nothing needs, dead code, long functions, and existing helpers the change could reuse. Suggest concrete edits with file paths, most valuable first. Leave style-only changes out.',
  model: null,
  readOnly: true,
}
const agent = (fields: object, id = 'a1') => ({ id, updatedAt: 1, ...fields })

function host(agents: unknown, existing: ManagedSkill[] = []) {
  const state = new Map<string, unknown>([['app-preferences', { autoTitles: false }]])
  if (agents !== undefined) state.set('custom-agents', agents)
  const skills = [...existing]
  const workspace = {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  }
  const learning = { skills: () => skills, write: (skill: ManagedSkill) => void skills.push(skill) }
  return {
    state,
    skills,
    run: () => convertCustomAgents(workspace, learning),
    review: () => (state.get('app-preferences') as Partial<AppPreferences>).pullRequestReview,
  }
}

it('turns on Review before pull requests for an untouched second-opinion, without a skill', () => {
  const h = host([agent(SECOND_OPINION)])
  h.run()
  expect(h.skills).toEqual([])
  expect(h.review()).toEqual({ enabled: true, step: null })
  expect(h.state.get('app-preferences')).toMatchObject({ autoTitles: false })
  expect(h.state.get('custom-agents')).toBeNull()
})

it('keeps an edited simplifier as the person’s own skill', () => {
  const h = host([agent({ ...SIMPLIFIER, instructions: 'Make it shorter.' })])
  h.run()
  expect(h.review()).toBeUndefined()
  expect(h.skills).toEqual([
    expect.objectContaining({
      name: 'simplifier',
      description: SIMPLIFIER.description,
      content: `Make it shorter.\n\n${READ_ONLY_SKILL_NOTE}`,
      status: 'active',
      projectId: null,
      changedBy: 'user',
      revision: 1,
    }),
  ])
})

it('makes security-reviewer and test-writer skills, noting read-only only where it was set', () => {
  const h = host([
    agent({ name: 'security-reviewer', description: 'Security.', instructions: 'Find holes.', readOnly: true }, 'a1'),
    agent({ name: 'test-writer', description: 'Tests.', instructions: 'Write tests.', readOnly: false }, 'a2'),
  ])
  h.run()
  expect(h.skills.map((skill) => [skill.name, skill.content])).toEqual([
    ['security-reviewer', `Find holes.\n\n${READ_ONLY_SKILL_NOTE}`],
    ['test-writer', 'Write tests.'],
  ])
})

it('names a skill by the agent’s handle and skips one whose name is taken', () => {
  const taken = { id: 's1', name: 'reviewer', projectId: null } as ManagedSkill
  const h = host(
    [
      agent({ name: 'Reviewer', description: 'd', instructions: 'Mine.', model: null, readOnly: false }, 'a1'),
      agent({ name: 'Release Notes', description: 'd', instructions: 'Notes.', model: null, readOnly: false }, 'a2'),
    ],
    [taken],
  )
  h.run()
  expect(h.skills.map((skill) => skill.name)).toEqual(['reviewer', 'release-notes'])
  expect(h.skills[0]).toBe(taken)
})

it('gives a plugin’s agent to the plugin as one of its skills', () => {
  const h = host([agent({ name: 'render-reviewer', description: 'd', instructions: 'i', readOnly: true }, 'pa')])
  h.state.set('plugins:v1', { plugins: [{ parts: { skills: ['s0'], agents: ['pa'] } }], indexes: [] })
  h.run()
  const plugins = h.state.get('plugins:v1') as { plugins: { parts: { skills: string[] } }[] }
  expect(plugins.plugins[0]!.parts.skills).toEqual(['s0', h.skills[0]!.id])
})

it('runs once, and does nothing when there were no custom agents', () => {
  const h = host([agent({ name: 'mine', description: 'd', instructions: 'i', readOnly: false })])
  h.run()
  h.run()
  expect(h.skills).toHaveLength(1)

  const empty = host(undefined)
  empty.run()
  expect(empty.skills).toEqual([])
  expect(empty.state.has('custom-agents')).toBe(false)
  expect(empty.review()).toBeUndefined()
})
