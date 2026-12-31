import { expect, it } from 'vitest'
import { visibleReply } from '../src/chat/visibleReply'

it('leaves out the line only Ramu reads, wherever it stands and while it arrives', () => {
  const line = 'INTRODUCED 3: {"name":"Budi"}'
  expect(visibleReply(`Nice to meet you.\n\n${line}`)).toBe('Nice to meet you.')
  expect(visibleReply(`Hello.\n\n${line}\n\nWhat can I do?`)).toBe('Hello.\n\nWhat can I do?')
  expect(visibleReply('Nice to meet you.\nINTRODUCED 3: {"na')).toBe('Nice to meet you.')
  expect(visibleReply('Someone INTRODUCED a bug here.')).toBe('Someone INTRODUCED a bug here.')
})
