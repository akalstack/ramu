import { expect, it } from 'vitest'
import type { AgentModel, ProviderCatalog, SkillInfo } from '@ramu/shared/types'
import { helperMentions } from '../src/composer/helperMentions'

const model = (provider: AgentModel['provider'], id: string, name: string, extra: Partial<AgentModel> = {}) => ({
  provider,
  id,
  name,
  efforts: ['low', 'medium', 'high'] as AgentModel['efforts'],
  defaultEffort: 'medium' as const,
  isDefault: false,
  ...extra,
})
const catalogs: ProviderCatalog[] = [
  {
    provider: 'claude-code',
    models: [
      model('claude-code', 'claude-opus-5-5', 'Opus 5.5'),
      model('claude-code', 'old', 'Opus 3', { isLegacy: true }),
    ],
  },
  { provider: 'codex', models: [model('codex', 'gpt-5.5', 'gpt-5.5')] },
  { provider: 'cursor', error: 'Signed out', models: [model('cursor', 'opus-cursor', 'Opus Cursor')] },
]
const skill = (name: string, extra: Partial<SkillInfo> = {}): SkillInfo => ({
  name,
  description: '',
  path: `/skills/${name}/SKILL.md`,
  ...extra,
})
const say = (text: string, values?: Record<string, string>) => text.replace('{0}', values?.['0'] ?? '')

it('lists models before skills, with the text each inserts', () => {
  const found = helperMentions(
    'op',
    catalogs,
    [skill('opinion', { model: 'opus-5.5', effort: 'high', readOnly: true })],
    say,
  )
  expect(found.map((entry) => [entry.kind, entry.label, entry.insertion])).toEqual([
    ['Model', '@opus-5.5', '@opus-5.5 '],
    ['Skill', '@opinion', '@opinion '],
  ])
  expect(found[1]!.description).toBe('Runs as a helper on Opus 5.5 · High')
})

it('leaves out legacy models, signed-out providers and a skill named like a model', () => {
  const found = helperMentions('opus', catalogs, [skill('opus-5.5'), skill('opus-review')], say)
  expect(found.map((entry) => entry.label)).toEqual(['@opus-5.5', '@opus-review'])
  expect(found[1]!.description).toBe('Runs as a helper on the thread’s model')
})

it('offers nothing until a name is typed, so a bare @ lists files', () => {
  expect(helperMentions('', catalogs, [skill('reviewer')], say)).toEqual([])
  expect(helperMentions('rev', catalogs, [skill('reviewer')], say).map((entry) => entry.label)).toEqual(['@reviewer'])
})
