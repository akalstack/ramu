import { expect, it } from 'vitest'
import type { SuiteApi, SuitePart } from '../src/connectors/suites/suite'
import { unansweredMail } from '../src/connectors/suites/watch'

const DAY = 86_400_000
const now = Date.parse('2026-12-07T12:00:00Z')

const part = (server: string, label: string): SuitePart => ({ server, label, address: '', tools: [] })
const api = (answers: (url: string) => Record<string, unknown>): SuiteApi => ({
  json: async (url) => answers(url),
  text: async () => '',
})
const header = (name: string, value: string) => ({ name, value })

it('lists Gmail conversations whose last message is the person’s own, sent long enough ago', async () => {
  const gmail = api((url) => {
    if (url.endsWith('/messages'))
      return { messages: [{ threadId: 'quiet' }, { threadId: 'answered' }, { threadId: 'quiet' }] }
    if (url.endsWith('/threads/quiet'))
      return {
        messages: [
          { labelIds: ['INBOX'], internalDate: String(now - 9 * DAY) },
          {
            labelIds: ['SENT'],
            internalDate: String(now - 5 * DAY),
            payload: { headers: [header('To', 'Ana <ana@example.com>, budi@example.com'), header('Subject', 'Quote')] },
          },
        ],
      }
    return { messages: [{ labelIds: ['SENT'], internalDate: String(now - 6 * DAY) }, { labelIds: ['INBOX'] }] }
  })
  const found = await unansweredMail([{ source: 'google:gmail', part: part('gmail', 'Gmail'), api: gmail }], 3, now)
  expect(found).toEqual([
    {
      key: 'google:gmail:quiet',
      mailbox: 'Gmail',
      to: 'ana@example.com',
      subject: 'Quote',
      sentAt: now - 5 * DAY,
      url: 'https://mail.google.com/mail/u/0/#all/quiet',
    },
  ])
})

it('lists Outlook sent mail with no newer inbox message in its conversation', async () => {
  const outlook = api((url) =>
    url.includes('sentitems')
      ? {
          value: [
            {
              conversationId: 'c1',
              subject: 'Invoice',
              sentDateTime: new Date(now - 4 * DAY).toISOString(),
              toRecipients: [{ emailAddress: { address: 'citra@example.com' } }],
              webLink: 'https://outlook.office.com/c1',
            },
            {
              conversationId: 'c2',
              subject: 'Answered',
              sentDateTime: new Date(now - 4 * DAY).toISOString(),
              toRecipients: [{ emailAddress: { address: 'dewi@example.com' } }],
            },
            {
              conversationId: 'c3',
              subject: 'Too new',
              sentDateTime: new Date(now - DAY).toISOString(),
              toRecipients: [{ emailAddress: { address: 'eka@example.com' } }],
            },
          ],
        }
      : { value: [{ conversationId: 'c2', receivedDateTime: new Date(now - 2 * DAY).toISOString() }] },
  )
  const found = await unansweredMail(
    [{ source: 'microsoft:outlook', part: part('outlook', 'Outlook'), api: outlook }],
    3,
    now,
  )
  expect(found.map((mail) => [mail.key, mail.to])).toEqual([['microsoft:outlook:c1', 'citra@example.com']])
})

it('leaves out a mailbox that fails, keeping the others', async () => {
  const broken: SuiteApi = { json: async () => Promise.reject(new Error('signed out')), text: async () => '' }
  expect(await unansweredMail([{ source: 'g', part: part('gmail', 'Gmail'), api: broken }], 3, now)).toEqual([])
})
