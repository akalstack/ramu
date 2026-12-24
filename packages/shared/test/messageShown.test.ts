import { expect, it } from 'vitest'
import { userMessageShown } from '../src/chat/messageShown'
import { queuedShows } from '../src/chat/queueActions'
import { isResumePrompt, RESUME_PROMPT, withHiddenContext } from '../src/chat/visibleMessage'
import type { Attachment } from '../src/types'

const memories = '\n\n<ramu-context>\nRamu memories that may apply to this message.\n</ramu-context>'
const file = { id: 'a', name: 'a.png', mimeType: 'image/png', size: 1 } as Attachment

it('draws no message that holds only what Ramu added for the agent', () => {
  for (const text of [RESUME_PROMPT, RESUME_PROMPT + memories, memories, '  \n'])
    expect(userMessageShown({ text })).toBe(false)
  expect(queuedShows({ id: 'q', text: RESUME_PROMPT + memories, mode: 'steer' })).toBe(false)
})

it('draws words, files alone and review comments alone', () => {
  expect(userMessageShown({ text: withHiddenContext('continue', 'x') })).toBe(true)
  expect(userMessageShown({ text: memories, attachments: [file] })).toBe(true)
  const comment = { path: 'a.ts', side: 'new', line: 1, endLine: 1, originalComment: 'Rename this' }
  const sent = withHiddenContext('', `<review-comments>\n${JSON.stringify([comment])}\n</review-comments>`)
  expect(userMessageShown({ text: sent })).toBe(true)
})

it('keeps Ramu notes that bring news and messages from others, and what the person wrote in a chat app', () => {
  expect(userMessageShown({ text: memories, from: { kind: 'ramu', title: 'Failing checks on {0}' } })).toBe(true)
  expect(userMessageShown({ text: 'x', from: { kind: 'ramu', title: 'Background commands ended' } })).toBe(false)
  expect(userMessageShown({ text: memories, from: { kind: 'thread-message', taskId: 't', title: 'Peer' } })).toBe(true)
})

it('knows Continue with memories added after it, and not the person writing the same words', () => {
  expect(isResumePrompt(RESUME_PROMPT + memories)).toBe(true)
  expect(isResumePrompt('Continue where you left off.')).toBe(false)
})
