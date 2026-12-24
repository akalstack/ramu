import { expect, it } from 'vitest'
import { chatReferences } from '../src/chat/chatReferences'
import { modelMentionProvider } from '../src/chat/modelMention'

it('tells a model handle from a file name, though both can have a dot', () => {
  expect(modelMentionProvider('opus-5.5')).toBe('claude-code')
  expect(modelMentionProvider('sonnet-5.5')).toBe('claude-code')
  expect(modelMentionProvider('gpt-5.6-sol')).toBe('codex')
  expect(modelMentionProvider('o3')).toBe('codex')
  expect(modelMentionProvider('gemini-3-pro')).toBe('antigravity')
  expect(modelMentionProvider('grok-4.7')).toBe('cursor')
  expect(modelMentionProvider('gpt.ts')).toBeNull()
  expect(modelMentionProvider('src/opus-5.5')).toBeNull()
  expect(modelMentionProvider('notes.md')).toBeNull()
})

it('makes @model a model reference and keeps @file a file reference', () => {
  const parts = chatReferences('ask @opus-5.5 about @src/app.ts')
  expect(parts.filter((part) => part.kind !== 'text')).toEqual([
    { kind: 'model', text: '@opus-5.5', target: 'opus-5.5' },
    { kind: 'file', text: '@src/app.ts', target: 'src/app.ts' },
  ])
})
