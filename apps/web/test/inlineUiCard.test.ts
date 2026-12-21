import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { applyInlineUi, type InlineSurface } from '@ramu/shared/chat/inlineUi'
import type { AgentEvent } from '@ramu/shared/types'
import { InlineUiCard, InlineUiSurface } from '../src/chat/InlineUiCard'
import { Notice } from '../src/components/notice'
import { toBlocks } from '../src/views/agent/lib/blocks'

vi.mock('../src/i18n', () => ({ useLanguage: () => 'en', t: (text: string) => text }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ invoke: vi.fn(), id: 'host' }),
  useHostConnection: () => ({ offline: false, name: 'Studio' }),
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))

const surface = (dataModel: Record<string, unknown>): InlineSurface => {
  const result = applyInlineUi(new Map(), [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'deploy',
        components: [
          { id: 'root', component: 'Column', children: ['title', 'targets', 'envs', 'go'] },
          { id: 'title', component: 'Text', text: { '@call': 'formatString', args: { value: 'Deploy **${/app}**' } } },
          {
            id: 'targets',
            component: 'ChoicePicker',
            label: 'Target',
            options: [
              { label: 'Staging', value: 'staging' },
              { label: 'Production', value: 'production' },
            ],
            value: { '@path': '/target' },
          },
          { id: 'envs', component: 'List', children: { componentId: 'env', path: '/envs' } },
          { id: 'env', component: 'Text', text: { '@path': 'name' }, variant: 'caption' },
          { id: 'go_label', component: 'Text', text: 'Deploy' },
          {
            id: 'go',
            component: 'Button',
            child: 'go_label',
            variant: 'primary',
            action: { event: { name: 'deploy', context: { target: { '@path': '/target' } } } },
            '@checks': [
              { condition: { '@call': 'required', args: { value: { '@path': '/target' } } }, message: 'Pick a target' },
            ],
          },
        ],
        dataModel,
      },
    },
  ])
  if (!result.ok) throw new Error(result.error)
  return result.surfaces[0]!
}
const render = (card: InlineSurface, live = true) =>
  renderToStaticMarkup(createElement(InlineUiCard, { surface: card, sessionId: 's', live }))

it('draws the card with bound text, templates and the chosen option', () => {
  const html = render(surface({ app: 'api', target: ['staging'], envs: [{ name: 'eu-1' }, { name: 'us-2' }] }))
  expect(html).toContain('<span>Deploy </span><strong>api</strong>')
  expect(html).toContain('eu-1')
  expect(html).toContain('us-2')
  expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Staging/)
  expect(html).toMatch(/role="radio" aria-checked="false"[^>]*>Production/)
})

it('keeps the button off until its checks pass, and on a view-only device', () => {
  const pending = render(surface({ app: 'api', target: [] }))
  expect(pending).toMatch(/<button[^>]*disabled=""[^>]*title="Pick a target"/)
  const ready = render(surface({ app: 'api', target: ['staging'] }))
  expect(ready).not.toMatch(/<button(?=[^>]*title="Pick a target")/)
  expect(render(surface({ app: 'api', target: ['staging'] }), false)).toMatch(
    /<button[^>]*disabled=""[^>]*><span[^>]*><span><span>Deploy<\/span>/,
  )
})

it('shows each card once, at its newest version, and drops a deleted card', () => {
  const first = surface({ app: 'api', target: [] })
  const second = { ...first, revision: 2 }
  const events: AgentEvent[] = [
    { kind: 'inline-ui', surface: first },
    { kind: 'text', text: 'Pick a target.' },
    { kind: 'inline-ui', surface: second },
  ]
  const cards = toBlocks(events).filter((block) => block.kind === 'event' && block.event.kind === 'inline-ui')
  expect(cards).toHaveLength(1)
  expect(cards[0]!.kind === 'event' && cards[0]!.event.kind === 'inline-ui' && cards[0]!.event.surface.revision).toBe(2)
  const deleted: AgentEvent = { kind: 'inline-ui', surface: { ...first, revision: 3, components: [], deleted: true } }
  expect(
    toBlocks([...events, deleted]).some((block) => block.kind === 'event' && block.event.kind === 'inline-ui'),
  ).toBe(false)
})

it('draws totals and lists over data joined to the model', () => {
  const result = applyInlineUi(new Map(), [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'trip',
        components: [
          { id: 'root', component: 'Column', children: ['total', 'list'] },
          {
            id: 'total',
            component: 'Text',
            text: { '@call': 'sum', args: { values: { '@path': '/records/spend' }, field: 'amount' } },
          },
          { id: 'list', component: 'List', children: { componentId: 'row', path: '/records/spend' } },
          { id: 'row', component: 'Text', text: { '@path': 'note' } },
        ],
      },
    },
  ])
  if (!result.ok) throw new Error(result.error)
  const html = renderToStaticMarkup(
    createElement(InlineUiSurface, {
      surface: result.surfaces[0]!,
      draftKey: 'artifact-card:a',
      canAct: true,
      label: 'Trip',
      extra: {
        records: {
          spend: [
            { id: '1', amount: 30, note: 'Taxi' },
            { id: '2', amount: 12, note: 'Lunch' },
          ],
        },
      },
      onRequest: async () => false,
    }),
  )
  expect(html).toContain('<span>42</span>')
  expect(html).toContain('Taxi')
  expect(html).toContain('Lunch')
})

it('draws an errand card with Ramu’s own parts: title, pill, facts, notice, rows, picture and a danger button', () => {
  const result = applyInlineUi(new Map(), [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'hotel',
        components: [
          {
            id: 'root',
            component: 'Column',
            children: ['title', 'state', 'facts', 'warn', 'rooms', 'cancel', 'tracker'],
          },
          { id: 'title', component: 'Text', text: 'Book Hotel Mulia', variant: 'h2' },
          { id: 'state', component: 'Badge', text: 'Held', tone: 'warning' },
          { id: 'facts', component: 'Column', children: ['checkin', 'guests'] },
          { id: 'checkin', component: 'Detail', label: 'Check-in', value: 'Fri 12 Dec', icon: 'hotel' },
          { id: 'guests', component: 'Detail', label: 'Guests', value: '2' },
          { id: 'warn', component: 'Notice', title: 'Not refundable', text: 'Paid now', tone: 'danger' },
          { id: 'rooms', component: 'List', children: { componentId: 'room', path: '/rooms' } },
          {
            id: 'room',
            component: 'Item',
            title: { '@path': 'name' },
            subtitle: 'Breakfast included',
            meta: { '@path': 'price' },
            image: { '@path': 'photo' },
            badge: 'Best',
            badgeTone: 'success',
            action: { event: { name: 'choose', context: { room: { '@path': 'id' } } } },
          },
          { id: 'cancel_label', component: 'Text', text: 'Cancel booking' },
          {
            id: 'cancel',
            component: 'Button',
            child: 'cancel_label',
            variant: 'danger',
            action: { event: { name: 'cancel' } },
          },
          { id: 'tracker', component: 'Image', url: 'http://tracker.test/pixel.gif' },
        ],
        dataModel: { rooms: [{ id: 'r1', name: 'Deluxe', price: 'Rp 1.250.000', photo: 'https://x.test/r1.jpg' }] },
      },
    },
  ])
  if (!result.ok) throw new Error(result.error)
  const html = render(result.surfaces[0]!)
  expect(html).toMatch(/<h3[^>]*font-semibold[^>]*><span><span>Book Hotel Mulia/)
  expect(html).toMatch(/bg-fill text-need[^>]*>.*Held/)
  expect(html).not.toContain('need-wash')
  expect(html).toContain('Check-in')
  expect(html).toMatch(/role="alert"[^>]*>.*Not refundable/)
  expect(html).toMatch(/role="list"[^>]*><div role="listitem"/)
  expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*Deluxe.*Rp 1\.250\.000/)
  expect(html).toMatch(
    /<img[^>]*src="https:\/\/x\.test\/r1\.jpg"[^>]*referrerPolicy="no-referrer"|<img[^>]*referrerPolicy="no-referrer"[^>]*src="https:\/\/x\.test\/r1\.jpg"/,
  )
  expect(html).not.toContain('tracker.test')
  expect(html).toMatch(/<button[^>]*color-mix\(in_srgb,var\(--bad\)[^>]*>.*Cancel booking/)
})

it('draws a warning notice on the quiet surface, with no coloured edge', () => {
  const html = renderToStaticMarkup(createElement(Notice, { tone: 'warn', title: 'Check this' }, 'Details'))
  expect(html).toContain('bg-fill')
  expect(html).not.toMatch(/need-wash|inset_2px/)
})
