import { expect, it } from 'vitest'
import type { AgentModel } from '../src/types'
import { skillHelperEfforts, skillHelperLabel } from '../src/chat/skillHelper'

const models = [
  { provider: 'claude-code', id: 'claude-opus-5-5', name: 'Opus 5.5', efforts: ['low', 'high', 'max'] },
  { provider: 'codex', id: 'gpt-5.5', name: 'GPT-5.5', efforts: ['low', 'xhigh'] },
] as AgentModel[]

it('names a skill’s helper model and effort as a helper row does, and nothing when both inherit', () => {
  expect(skillHelperLabel({ model: 'opus-5.5', effort: 'high' }, models)).toBe('Opus 5.5 · High')
  expect(skillHelperLabel({ model: 'gpt-5.5' }, models)).toBe('GPT-5.5')
  expect(skillHelperLabel({ effort: 'xhigh' }, models)).toBe('Extra High effort')
  expect(skillHelperLabel({ readOnly: true }, models)).toBe('')
})

it('offers the chosen model’s efforts, or every listed one while the model inherits', () => {
  expect(skillHelperEfforts('gpt-5.5', models)).toEqual(['low', 'xhigh'])
  expect(skillHelperEfforts(undefined, models)).toEqual(['low', 'high', 'xhigh', 'max'])
})
