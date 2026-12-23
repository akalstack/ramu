import { describe, expect, it } from 'vitest'
import { asksForSubagents, messageAsksForSubagents } from '../src/subagentRequests'
import { roomInUse } from '../src/resources'

describe('asking for subagents', () => {
  it.each([
    'Use subagents to survey the API',
    'review this with a sub-agent please',
    'Run three agents in parallel on the tests',
    'Delegate the docs to someone cheaper',
    'pakai subagen untuk cari semua pemanggilnya',
    'delegasikan ke agen lain',
    '@opus what do you think of this approach?',
    '/code-review high',
  ])('hears a request in "%s"', (text) => expect(asksForSubagents(text)).toBe(true))

  it.each(["Don't use subagents here", 'Fix it without any sub-agents', 'jangan pakai subagen'])(
    'hears a refusal in "%s"',
    (text) => expect(asksForSubagents(text)).toBe(false),
  )

  it.each([
    'Fix the login page',
    'Look at @src/app.ts and @notes.md',
    'Rename the user-agent header',
    'Open /usr/local/bin and list it',
  ])('hears nothing about them in "%s"', (text) => expect(asksForSubagents(text)).toBeNull())

  it("counts the person's words and a brief that passes them on, not Ramu's notes or a stranger's chat message", () => {
    const text = 'Use subagents for this'
    const chat = { kind: 'channel-message', channel: 'Telegram', sender: 'S', detail: text } as const
    expect(messageAsksForSubagents(text)).toBe(true)
    expect(messageAsksForSubagents('framed', { kind: 'thread-message', title: 'Lead', detail: text })).toBe(true)
    expect(messageAsksForSubagents('framed', { ...chat, owner: true })).toBe(true)
    expect(messageAsksForSubagents(text, chat)).toBeNull()
    expect(messageAsksForSubagents(text, { kind: 'ramu' } as never)).toBeNull()
  })
})

it('counts a subagent as half an agent, and none for a host that does not report them', () => {
  const counts = { agents: 2, devices: 0, heavyCommands: 1, servers: 0 }
  expect(roomInUse({ ...counts, subagents: 3 })).toBe(4)
  expect(roomInUse(counts)).toBe(2.5)
})
