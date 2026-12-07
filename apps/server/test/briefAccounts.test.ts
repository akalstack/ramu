import { expect, it } from 'vitest'
import { BriefAccountsReader, type BriefAccountPart } from '../src/background/briefAccounts'
import type { SuiteApi, SuitePart, SuiteTool } from '../src/connectors/suites/suite'

const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime()
const now = at(7, 8)
const api = {} as SuiteApi

const fakeTool = (name: string, run: (input: Record<string, unknown>) => unknown): SuiteTool => ({
  name,
  title: name,
  description: '',
  input: {},
  readOnly: true,
  destructive: false,
  untrusted: true,
  run: async (input) => run(input as Record<string, unknown>),
})

const gmail: SuitePart = {
  server: 'gmail',
  label: 'Gmail',
  address: '',
  tools: [
    fakeTool('gmail_search', () => ({
      messages: [
        {
          id: 'q1',
          threadId: 't1',
          from: 'Ana <ana@example.com>',
          subject: 'Numbers',
          date: new Date(at(5, 9)).toUTCString(),
          snippet: 'Can you…',
        },
        { id: 'n1', from: 'noreply@shop.com', subject: 'Sale', date: new Date(at(6, 9)).toUTCString(), snippet: '' },
      ],
    })),
    fakeTool('gmail_read', ({ id }) => ({ body: `Full text of ${String(id)}: can you send the Q3 numbers?` })),
  ],
}

const calendar: SuitePart = {
  server: 'google-calendar',
  label: 'Google Calendar',
  address: '',
  tools: [
    fakeTool('calendar_list_events', () => [
      {
        id: 'e1',
        title: 'Review',
        start: new Date(at(7, 10)).toISOString(),
        end: new Date(at(7, 11)).toISOString(),
        attendees: [{ email: 'me@example.com' }, { email: 'bo@example.com' }],
        description: '',
      },
      {
        id: 'e2',
        title: 'Declined',
        start: new Date(at(7, 10)).toISOString(),
        end: new Date(at(7, 11)).toISOString(),
        attendees: [{ email: 'me@example.com', response: 'declined' }],
      },
      { id: 'e3', title: 'Holiday', start: '2026-12-07', end: '2026-12-08' },
    ]),
  ],
}

function fakeHost(parts: BriefAccountPart[], answer = '') {
  const state = new Map<string, unknown>()
  const prompts: string[] = []
  const reader = new BriefAccountsReader({
    parts: async () => parts,
    analyze: async (prompt) => {
      prompts.push(prompt)
      return answer
    },
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
  })
  return { reader, prompts }
}

const both: BriefAccountPart[] = [
  { source: 'g:gmail', account: 'me@example.com', part: gmail, api },
  { source: 'g:google-calendar', account: 'me@example.com', part: calendar, api },
]

it('reads the chosen accounts once a day with one model pass, and flags mail and meetings with why', async () => {
  const { reader, prompts } = fakeHost(
    both,
    JSON.stringify({ replies: [{ id: 'm1', reason: 'request', draft: 'Sure, [numbers] attached.' }] }),
  )
  await reader.prepare('2026-12-07', now)
  await reader.prepare('2026-12-07', now + 60_000)
  expect(prompts).toHaveLength(1)
  // The pass reads the message's text, not just its preview, and never the machine's mail.
  expect(prompts[0]).toContain('can you send the Q3 numbers?')
  expect(prompts[0]).not.toContain('noreply@shop.com')
  const part = reader.today('2026-12-07')!
  expect(part.items.map((item) => [item.kind, item.reason, item.account])).toEqual([
    ['reply', 'request', 'me@example.com'],
    ['meeting', 'no-prep', 'me@example.com'],
  ])
  expect(reader.today('2026-12-08')).toBeNull()
})

it('keeps the person’s edit, and hands the edited reply to be sent with the account’s send tool', async () => {
  const { reader } = fakeHost(both, JSON.stringify({ replies: [{ id: 'm1', reason: 'question', draft: 'Draft one' }] }))
  await reader.prepare('2026-12-07', now)
  const id = reader.today('2026-12-07')!.items[0]!.id
  reader.saveDraft(id, 'Edited once')
  expect(reader.today('2026-12-07')!.items[0]).toMatchObject({ draft: 'Edited once' })

  const { prompt } = reader.send(id, 'Final words')
  expect(prompt).toContain('gmail_send')
  expect(prompt).toContain('"q1"')
  expect(prompt).toContain('Final words')
  expect(prompt).toContain('"ana@example.com"')
  // Sent once: it leaves the brief and cannot be sent again.
  expect(reader.today('2026-12-07')!.items.map((item) => item.kind)).toEqual(['meeting'])
  expect(() => reader.send(id, 'Again')).toThrow('already dealt with')
})

it('makes no model call without mail to read, and nothing at all with no account chosen', async () => {
  const calendarOnly = fakeHost([both[1]!])
  await calendarOnly.reader.prepare('2026-12-07', now)
  expect(calendarOnly.prompts).toEqual([])
  expect(calendarOnly.reader.today('2026-12-07')!.items).toHaveLength(1)

  const none = fakeHost([])
  await none.reader.prepare('2026-12-07', now)
  expect(none.prompts).toEqual([])
  expect(none.reader.today('2026-12-07')).toBeNull()
})

it('names an account it could not read and still shows the rest', async () => {
  const broken: SuitePart = {
    ...gmail,
    tools: [
      fakeTool('gmail_search', () => {
        throw new Error('401')
      }),
    ],
  }
  const { reader } = fakeHost([{ ...both[0]!, account: 'work@example.com', part: broken }, both[1]!])
  await reader.prepare('2026-12-07', now)
  expect(reader.today('2026-12-07')).toMatchObject({ failed: ['work@example.com'], count: 1 })
})
