import { expect, it } from 'vitest'
import { messagePreview } from '../src/chat/messagePreview'

it('shows a short message whole', () => {
  expect(messagePreview('Fix the date test\nand run it')).toBeNull()
})

it('keeps the first lines of a long message', () => {
  const text = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n')
  const preview = messagePreview(text)!
  expect(preview.split('\n')).toHaveLength(12)
  expect(preview.startsWith('line 0')).toBe(true)
})

it('folds a long sub-agent brief with a list, as on the desktop and the phone alike', () => {
  const brief = [
    'Implement the Settings audit:',
    ...Array.from({ length: 20 }, (_, i) => `- item ${i}`),
    'Report back.',
  ]
  expect(messagePreview(brief.join('\n'))).not.toBeNull()
})

it('closes a code block the preview stops inside, so the rest renders as text', () => {
  const text = ['Here is the log:', '```', ...Array.from({ length: 60 }, (_, i) => `entry ${i}`), '```'].join('\n')
  const preview = messagePreview(text)!
  expect(preview.endsWith('\n```')).toBe(true)
  expect(preview.split('\n').filter((line) => line.startsWith('```'))).toHaveLength(2)
})

it('cuts one enormous line by length', () => {
  const preview = messagePreview('x'.repeat(5000))!
  expect(preview.length).toBeLessThanOrEqual(901)
  expect(preview.endsWith('…')).toBe(true)
})
