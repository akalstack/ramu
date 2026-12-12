import { expect, it } from 'vitest'
import type { AgentEvent } from '../src/types'
import {
  LAST_MESSAGE_PREVIEW_CHARS,
  chatRowLine,
  lastMessagePreview,
  newestPreview,
  previewText,
} from '../src/chat/lastMessagePreview'

const say = (text: string, values?: Record<string, string>) =>
  text.replace(/\{(\d)\}/g, (_, key: string) => values?.[key] ?? '')

it('reads the agent’s reply as one plain line without Markdown or memory citations', () => {
  expect(
    lastMessagePreview({
      kind: 'text',
      text: '## Done\n\nI fixed **the login bug** [memory:abc123def] in [auth.ts](src/auth.ts).\n\n- `pnpm test` passes',
    }),
  ).toEqual({ by: 'agent', text: 'Done I fixed the login bug in auth.ts. pnpm test passes' })
})

it('keeps credentials out of a preview', () => {
  const preview = lastMessagePreview({
    kind: 'text',
    text: 'Use GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789 now',
  })
  expect(preview?.text).not.toMatch(/ghp_/)
  expect(preview?.text).toMatch(/\[redacted\]/)
})

it('cuts a long message at a word within the limit', () => {
  const preview = lastMessagePreview({ kind: 'text', text: `${'word '.repeat(80)}end` })
  expect(preview!.text.endsWith('…')).toBe(true)
  expect(preview!.text.length).toBeLessThanOrEqual(LAST_MESSAGE_PREVIEW_CHARS + 1)
})

it('says the person’s message after You:, without the context Ramu appends', () => {
  const preview = lastMessagePreview({
    kind: 'user',
    text: 'Can you check the build?\n\n<ramu-context>\nsecret plan\n</ramu-context>',
  })
  expect(preview).toEqual({ by: 'person', text: 'Can you check the build?' })
  expect(previewText(preview, say)).toBe('You: Can you check the build?')
})

it('names a picture or a file sent without words', () => {
  const image = lastMessagePreview({
    kind: 'user',
    text: '',
    attachments: [{ id: '1', name: 'shot.png', size: 1, mimeType: 'image/png', path: '/a' }],
  })
  expect(previewText(image, say)).toBe('You: Image')
  const file = lastMessagePreview({
    kind: 'content',
    content: [{ type: 'resource', uri: 'file:///a.pdf', name: 'a.pdf', mimeType: 'application/pdf' }],
  })
  expect(previewText(file, say)).toBe('File')
})

it('puts a group member’s name before what they wrote in a chat app, and not in a direct message', () => {
  const from = { kind: 'channel-message' as const, channel: 'Telegram', sender: 'Dina', detail: 'Lunch at 12?' }
  const group = lastMessagePreview({ kind: 'user', text: 'framing', from: { ...from, conversation: 'Team' } })
  expect(previewText(group, say)).toBe('Dina: Lunch at 12?')
  expect(previewText(lastMessagePreview({ kind: 'user', text: 'framing', from }), say)).toBe('Lunch at 12?')
  const own = lastMessagePreview({ kind: 'user', text: 'framing', from: { ...from, owner: true } })
  expect(previewText(own, say)).toBe('You: Lunch at 12?')
})

it('skips helpers, reports and replies with nothing readable for the newest message of the conversation', () => {
  const events: AgentEvent[] = [
    { kind: 'text', text: '```\nonly code\n```' },
    { kind: 'text', text: 'helper words', agentId: 'h1' } as AgentEvent,
    {
      kind: 'user',
      text: 'report',
      from: { kind: 'thread-report', taskId: 't', title: 'Fix', outcome: 'completed' },
    },
    { kind: 'text', text: 'All set.' },
  ]
  expect(newestPreview(events)).toEqual({ by: 'agent', text: 'All set.' })
  expect(newestPreview([])).toBeNull()
  expect(previewText(null, say)).toBe('')
})

it('leads a chat row’s second line with its state, then what it asks, its step or else its latest message', () => {
  expect(chatRowLine({ preview: 'You: hi' })).toEqual({ lead: null, body: 'You: hi', host: null })
  expect(chatRowLine({ state: 'Working', step: 'Running · pnpm test', preview: 'Done' })).toEqual({
    lead: 'Working',
    body: 'Running · pnpm test',
    host: null,
  })
  expect(chatRowLine({ state: 'Needs input', request: 'Which branch?', preview: 'Done', host: 'mini' })).toEqual({
    lead: 'Needs input',
    body: 'Which branch?',
    host: 'mini',
  })
  // Before the first message the line is still there, empty, so the row keeps its height.
  expect(chatRowLine({})).toEqual({ lead: null, body: '', host: null })
})
