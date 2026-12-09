import { expect, it } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentModel, type AgentSettings } from '@ramu/shared/types'
import { mentionedSkill, skillBrief, skillSettings, type HelperSkill } from '../src/background/skillHelpers'
import { checkedSkillHelper, skillHelperFrontmatter, skillHelperOf } from '../src/memory/skillFiles'

const models = [
  { provider: 'claude-code', id: 'claude-opus-5-5', name: 'Opus 5.5', efforts: ['low', 'high', 'max'] },
  { provider: 'codex', id: 'gpt-5.5', name: 'GPT-5.5', efforts: ['low', 'high'], defaultEffort: 'high' },
] as AgentModel[]
const base: AgentSettings = {
  ...DEFAULT_AGENT_SETTINGS,
  provider: 'claude-code',
  model: 'claude-opus-5-5',
  effort: 'max',
  accountId: 'work',
}
const reviewer: HelperSkill = { name: 'reviewer', content: 'Read every changed line.', readOnly: true }

it('names a skill on a brief line only when no model has that handle', () => {
  const skills: Record<string, HelperSkill> = { reviewer, 'gpt-5.5': { name: 'gpt-5.5', content: 'Shadowed.' } }
  const lookup = (name: string) => skills[name] ?? null
  expect(mentionedSkill('Context first\n  @Reviewer check auth', models, lookup)).toEqual({
    skill: reviewer,
    mention: 'Reviewer',
  })
  expect(mentionedSkill('@gpt-5.5 second opinion', models, lookup)).toBeNull()
  expect(mentionedSkill('@nobody look', models, lookup)).toBeNull()
  expect(mentionedSkill('mail me@reviewer', models, lookup)).toBeNull()
})

it("runs on the skill's model and effort, and on the asking thread's for what it leaves out", () => {
  expect(skillSettings({}, models, base)).toEqual({ settings: base })
  // Another provider's model signs in with its own login; an effort the model lacks falls to its default.
  expect(skillSettings({ model: 'gpt-5.5' }, models, base).settings).toEqual({
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'codex',
    model: 'gpt-5.5',
    effort: 'high',
  })
  expect(skillSettings({ model: 'gpt-5.5', effort: 'low' }, models, base).settings.effort).toBe('low')
  expect(skillSettings({ effort: 'low' }, models, base).settings).toEqual({ ...base, effort: 'low' })
})

it("falls back to the asking thread's model and says so when the skill's isn't signed in", () => {
  expect(skillSettings({ model: 'gemini-3' }, models, base)).toEqual({
    settings: base,
    note: "gemini-3 is not signed in on this host, so it runs on this thread's model.",
  })
  expect(skillSettings({ model: 'gpt-5.5', effort: 'max' }, models, base)).toMatchObject({
    settings: { model: 'gpt-5.5', effort: 'high' },
    note: 'GPT-5.5 has no max effort, so it runs at high.',
  })
})

it('briefs the helper with the skill, then the request without its @name', () => {
  expect(skillBrief(reviewer, 'Look at this first.\n@reviewer check auth', 'reviewer')).toBe(
    'Follow the skill "reviewer". Its instructions:\n\nRead every changed line.\n\n---\n\nWhat you are asked:\n\nLook at this first.\ncheck auth',
  )
  expect(skillBrief(reviewer, '@reviewer', 'reviewer')).toBe(
    'Follow the skill "reviewer". Its instructions:\n\nRead every changed line.',
  )
})

it('reads model, effort and read-only from SKILL.md frontmatter, with inherit the same as left out', () => {
  expect(skillHelperFrontmatter({ model: 'opus-5.5', effort: 'High', 'read-only': true })).toEqual({
    model: 'opus-5.5',
    effort: 'high',
    readOnly: true,
  })
  expect(skillHelperFrontmatter({ model: 'inherit', effort: 'inherit', 'read-only': 'false' })).toEqual({})
  expect(skillHelperFrontmatter({ model: 'rm -rf /', effort: 'turbo', 'read-only': 'yes' })).toEqual({})
  expect(skillHelperFrontmatter(null)).toEqual({})
  expect(skillHelperOf('---\nname: a\ndescription: b\nmodel: gpt-5.5\nread-only: true\n---\nDo it.\n')).toEqual({
    helper: { model: 'gpt-5.5', readOnly: true },
    content: 'Do it.\n',
  })
  expect(skillHelperOf('No frontmatter.')).toEqual({ helper: {}, content: 'No frontmatter.' })
  expect(skillHelperOf('---\n: [\n---\nBroken.')).toEqual({ helper: {}, content: 'Broken.' })
})

it("checks a helper choice against this host's models, keeping the handle agent_models lists", () => {
  expect(checkedSkillHelper({ model: 'claude-opus-5-5', effort: 'max', readOnly: true }, models)).toEqual({
    model: 'opus-5.5',
    effort: 'max',
    readOnly: true,
  })
  expect(checkedSkillHelper({ model: 'inherit', effort: 'inherit', readOnly: false }, models)).toEqual({})
  expect(checkedSkillHelper({ effort: 'ultra' }, [])).toEqual({ effort: 'ultra' })
  expect(() => checkedSkillHelper({ model: 'gemini-3' }, models)).toThrow('Name a model from: opus-5.5, gpt-5.5')
  expect(() => checkedSkillHelper({ model: 'gpt-5.5', effort: 'max' }, models)).toThrow('GPT-5.5 takes low, high')
  expect(() => checkedSkillHelper({ effort: 'turbo' }, models)).toThrow('Choose an effort')
})
