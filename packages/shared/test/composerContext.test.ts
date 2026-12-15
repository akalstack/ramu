import { expect, it } from 'vitest'
import { buildComposerContext, withoutTabContext } from '../src/chat/composerContext'

it('attaches only the files the person added, each once, with unsaved edits', () => {
  const file = { repoId: 'repo', path: 'notes.md' }
  expect(
    buildComposerContext([file, { ...file }, { repoId: 'repo', path: 'voice.wav' }], (entry) =>
      entry.path === 'notes.md' ? 'unsaved' : undefined,
    ),
  ).toEqual([
    { ...file, source: 'mention', content: 'unsaved' },
    { repoId: 'repo', path: 'voice.wav', source: 'mention', content: undefined },
  ])
})

it('bounds the files and each unsaved buffer to what the host accepts', () => {
  const files = Array.from({ length: 40 }, (_, index) => ({ repoId: 'repo', path: `${index}.txt` }))
  const context = buildComposerContext(files, () => 'x'.repeat(1_000_001))
  expect(context).toHaveLength(30)
  expect(context[0]!.content).toHaveLength(1_000_000)
})

it('drops the tabs an earlier version attached to a saved message', () => {
  const mention = { repoId: 'repo', path: 'notes.md', source: 'mention' as const }
  expect(withoutTabContext([mention, { repoId: 'repo', path: 'voice.wav', source: 'tab' }])).toEqual([mention])
  expect(withoutTabContext(undefined)).toEqual([])
})
