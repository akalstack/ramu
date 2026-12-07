import { expect, it } from 'vitest'
import {
  BRIEF_MAIL_READ,
  BRIEF_REPLIES,
  briefAccountChoices,
  briefAccountItems,
  mailAddress,
  mailCandidates,
  meetingFlags,
  parseBriefMail,
  type CalendarEvent,
  type MailCandidate,
} from '../src/briefAccounts'
import type { InstalledPlugin } from '../src/plugins'
import { daysAgo } from '../src/briefAccountText'

const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes).getTime()
const now = at(7, 8)

const mail = (fields: Partial<MailCandidate>): MailCandidate => ({
  source: 'g:gmail',
  account: 'me@example.com',
  service: 'Gmail',
  messageId: 'm',
  from: 'Ana <ana@example.com>',
  subject: 'Budget',
  at: at(6, 10),
  text: 'Can you send the numbers?',
  ...fields,
})

const event = (fields: Partial<CalendarEvent>): CalendarEvent => ({
  source: 'g:google-calendar',
  account: 'me@example.com',
  service: 'Google Calendar',
  id: 'e',
  title: 'Sync',
  start: at(7, 10),
  end: at(7, 11),
  people: 2,
  prepared: true,
  ...fields,
})

it('reads the address out of a sender line', () => {
  expect(mailAddress('Ana Putri <Ana@Example.com>')).toBe('ana@example.com')
  expect(mailAddress('bob@example.com')).toBe('bob@example.com')
  expect(mailAddress('Nobody')).toBe('')
})

it('reads only recent mail from people, not machines or the person, one per conversation, newest first', () => {
  const picked = mailCandidates(
    [
      mail({ messageId: 'old', at: at(1, 9) }),
      mail({ messageId: 'robot', from: 'GitHub <noreply@github.com>' }),
      mail({ messageId: 'news', from: 'newsletter+weekly@shop.com' }),
      mail({ messageId: 'self', from: 'Me <me@example.com>' }),
      mail({ messageId: 'first', subject: 'Budget', at: at(6, 9) }),
      mail({ messageId: 'again', subject: 'Re: Budget', at: at(6, 11) }),
      mail({ messageId: 'other', subject: 'Lunch?', at: at(7, 7) }),
      mail({ messageId: 'future', at: at(8, 9) }),
    ],
    now,
  )
  expect(picked.map((message) => message.messageId)).toEqual(['other', 'again'])
})

it('reads at most a bounded number of messages for the one pass', () => {
  const many = Array.from({ length: 30 }, (_, index) => mail({ messageId: `m${index}`, subject: `Topic ${index}` }))
  expect(mailCandidates(many, now)).toHaveLength(BRIEF_MAIL_READ)
})

it('turns the pass’s answer into replies to the messages it was shown, and drops anything else', () => {
  const candidates = [mail({ messageId: 'a' }), mail({ messageId: 'b', from: 'bob@example.com', subject: 'Plan' })]
  const answer = JSON.stringify({
    replies: [
      { id: 'm2', reason: 'decision', draft: ' Let us go with plan B. ' },
      { id: 'm2', reason: 'question', draft: 'twice' },
      { id: 'm9', reason: 'question', draft: 'unknown message' },
      { id: 'm1', reason: 'something else', draft: 'Here are the numbers: [attach]' },
      { id: 'm1', reason: 'question', draft: '' },
    ],
  })
  const replies = parseBriefMail('```json\n' + answer + '\n```', candidates)
  expect(replies.map((reply) => [reply.messageId, reply.reason, reply.draft, reply.to])).toEqual([
    ['b', 'decision', 'Let us go with plan B.', 'bob@example.com'],
    ['a', 'question', 'Here are the numbers: [attach]', 'ana@example.com'],
  ])
  expect(replies[0]!.id).toBe('reply:g:gmail:b')
  expect(parseBriefMail('not json', candidates)).toEqual([])
})

it('drafts at most a few replies, however many the pass returns', () => {
  const candidates = Array.from({ length: 10 }, (_, index) => mail({ messageId: `x${index}` }))
  const answer = { replies: candidates.map((_, index) => ({ id: `m${index + 1}`, reason: 'request', draft: 'ok' })) }
  expect(parseBriefMail(JSON.stringify(answer), candidates)).toHaveLength(BRIEF_REPLIES)
})

it('flags today’s meetings ahead that clash, naming the other, or have no agenda for other people', () => {
  const flags = meetingFlags(
    [
      event({ id: 'a', title: 'Design review', start: at(7, 10), end: at(7, 11) }),
      event({ id: 'b', title: 'Hiring sync', start: at(7, 10, 30), end: at(7, 11, 30) }),
      // The same meeting on the other calendar is not a clash.
      event({ id: 'a2', source: 'm:outlook-calendar', title: 'Design review', start: at(7, 10), end: at(7, 11) }),
      event({ id: 'bare', title: '1:1', start: at(7, 14), end: at(7, 14, 30), people: 1, prepared: false }),
      event({ id: 'alone', title: 'Focus', start: at(7, 15), end: at(7, 16), people: 0, prepared: false }),
      event({ id: 'past', title: 'Standup', start: at(7, 6), end: at(7, 7), prepared: false }),
      event({ id: 'tomorrow', title: 'Planning', start: at(8, 9), end: at(8, 10), prepared: false }),
    ],
    now,
  )
  expect(flags.map((flag) => [flag.title, flag.reason, flag.overlaps])).toEqual([
    ['Design review', 'conflict', 'Hiring sync'],
    ['Hiring sync', 'conflict', 'Design review'],
    ['1:1', 'no-prep', undefined],
  ])
})

it('lists replies before meetings and counts what the cap leaves out', () => {
  const replies = parseBriefMail(JSON.stringify({ replies: [{ id: 'm1', reason: 'question', draft: 'Yes' }] }), [
    mail({}),
  ])
  const meetings = meetingFlags(
    Array.from({ length: 9 }, (_, index) =>
      event({
        id: `e${index}`,
        title: `M${index}`,
        start: at(7, 9 + index),
        end: at(7, 9 + index, 30),
        prepared: false,
      }),
    ),
    now,
  )
  const part = briefAccountItems(replies, meetings, ['bad@example.com'])
  expect(part.items[0]!.kind).toBe('reply')
  expect(part.items).toHaveLength(8)
  expect(part.count).toBe(10)
  expect(part.failed).toEqual(['bad@example.com'])
})

it('counts days by the calendar, not by 24 hours', () => {
  expect(daysAgo(at(7, 1), at(7, 23))).toBe(0)
  expect(daysAgo(at(6, 23), at(7, 1))).toBe(1)
  expect(daysAgo(at(4, 12), at(7, 8))).toBe(3)
})

it('offers only signed-in Google and Microsoft connectors that have mail or calendar on', () => {
  const plugin = (fields: Partial<InstalledPlugin>): InstalledPlugin =>
    ({
      id: 'g',
      name: 'google',
      enabled: true,
      source: { kind: 'built-in' },
      credentials: [{ id: 'oauth', label: 'Google', state: 'saved', account: 'me@example.com', identities: [] }],
      parts: [{ server: 'gmail', label: 'Gmail', connectionId: null, on: true }],
      ...fields,
    }) as InstalledPlugin
  expect(
    briefAccountChoices([
      plugin({}),
      plugin({ id: 'off', enabled: false }),
      plugin({ id: 'out', credentials: [{ id: 'oauth', label: '', state: 'missing', account: null, identities: [] }] }),
      plugin({ id: 'drive', parts: [{ server: 'drive', label: 'Drive', connectionId: null, on: true }] }),
      plugin({
        id: 'ms',
        name: 'microsoft',
        credentials: [{ id: 'o', label: '', state: 'saved', account: null, identities: [] }],
      }),
      plugin({ id: 'jira', name: 'jira' }),
    ]),
  ).toEqual([
    { id: 'g', name: 'Google', account: 'me@example.com' },
    { id: 'ms', name: 'Microsoft', account: null },
  ])
})
