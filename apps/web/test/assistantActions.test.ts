// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { AssistantText } from '../src/views/agent/components/AssistantText'
import { MESSAGE_ACTION_EVENT, type MessageActionDetail } from '../src/views/agent/components/MessageMore'

type Item = { key: string; keys?: string; onSelect(): void }
const menu = vi.hoisted(() => ({ items: null as null | (() => unknown[]), viewOnly: false }))
vi.mock('../src/Menu', () => ({
  Menu: ({ label, items }: { label: string; items: () => unknown[] }) => {
    menu.items = items
    return createElement('button', { 'aria-label': label })
  },
}))
vi.mock('../src/composer/useViewOnly', () => ({ useViewOnly: () => menu.viewOnly }))

vi.mock('../src/i18n', () => ({
  useLanguage: () => 'en',
  t: (text: string) => text,
  formatLocale: () => 'en-US',
}))
vi.mock('../src/chat/ChatCodeBlock', () => ({ chatCodeComponents: {} }))
vi.mock('../src/ipc', () => ({ copyText: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/chat/ChatReferences', () => ({
  ChatLink: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('../src/commands', () => ({ formatKeys: (keys: string) => keys }))
vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<'button'> & { variant?: string; size?: string }) => createElement('button', props),
}))
vi.mock('../src/views/agent/components/CopyButton', () => ({
  CopyButton: () => createElement('button', { 'aria-label': 'Copy' }),
}))

const event = { kind: 'text' as const, text: 'An earlier agent reply.', at: 1_800_000_000_000 }
/** Classes of the shadcn message footer that holds the actions. */
const footerClasses = (html: string) => html.match(/<div data-slot="message-footer" class="([^"]*)"/)?.[1]?.split(' ')
const render = (props: Partial<ComponentProps<typeof AssistantText>> = {}) =>
  renderToStaticMarkup(createElement(AssistantText, { event, generating: false, ...props }))

it('gives a completed reply Copy, More actions and its time, in that order', () => {
  const html = render()
  const row = html.slice(html.indexOf('data-slot="message-footer"'))
  expect([...row.matchAll(/aria-label="([^"]*)"|<(time)/g)].map((match) => match[1] ?? match[2])).toEqual([
    'Copy',
    'More actions',
    'time',
  ])
  const classes = footerClasses(html)
  expect(classes).toBeDefined()
  expect(classes).toContain('opacity-0')
  expect(classes).toContain('group-hover/message:opacity-100')
  expect(classes).toContain('focus-within:opacity-100')
})

it('keeps only the latest completed reply’s actions always visible', () => {
  const html = render({ latest: true })
  const classes = footerClasses(html)
  expect(classes).toContain('opacity-100')
  expect(classes).not.toContain('opacity-0')
  expect(html).toContain('aria-label="Copy"')
})

it('waits for a streaming reply to finish before offering message actions', () => {
  expect(render({ generating: true, latest: true })).not.toContain('aria-label="Copy"')
})

it('preserves explicit opt-outs in embedded transcripts', () => {
  expect(render({ actions: false })).not.toContain('aria-label="Copy"')
})

const items = (props: Parameters<typeof render>[0] = {}) => {
  render(props)
  return menu.items!() as Item[]
}

it('keeps the rest in the menu, in the phone’s order and with its shortcuts', () => {
  expect(items({ forkSeq: 7 }).map(({ key, keys }) => [key, keys])).toEqual([
    ['quote', 'mod+shift+q'],
    ['aside', 'mod+shift+a'],
    ['quote-new', undefined],
    ['fork', undefined],
  ])
  // Only on replies the thread can fork from.
  expect(items().map(({ key }) => key)).not.toContain('fork')
  // A chat starts a thread instead.
  expect(items({ forkSeq: 7, inChat: true }).map(({ key }) => key)).toEqual([
    'quote',
    'aside',
    'quote-new',
    'start-thread',
  ])
})

it('offers someone who can only view just a quote in a new thread', () => {
  menu.viewOnly = true
  expect(items({ forkSeq: 7 }).map(({ key }) => key)).toEqual(['quote-new'])
  menu.viewOnly = false
})

it('sends the chosen action to the chat the reply is in', () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const place = document.body.appendChild(document.createElement('div'))
  const root = createRoot(place)
  const got: MessageActionDetail[] = []
  place.addEventListener(MESSAGE_ACTION_EVENT, (e) => got.push((e as CustomEvent<MessageActionDetail>).detail))
  act(() => root.render(createElement(AssistantText, { event, generating: false, forkSeq: 7 })))
  ;(menu.items!() as Item[]).find(({ key }) => key === 'fork')!.onSelect()
  expect(got).toEqual([{ action: 'fork', text: event.text, from: 'assistant', seq: 7 }])
  act(() => root.unmount())
  place.remove()
})

it('reads the full date to a screen reader and hides the changing words from it', () => {
  const place = document.createElement('div')
  place.innerHTML = render({ event: { ...event, at: Date.now() - 5 * 60_000 } })
  const time = place.querySelector('time')!
  expect(time.querySelector('[aria-hidden]')!.textContent).toBe('5m ago')
  expect(time.querySelector('.sr-only')!.textContent).toBe(time.title)
  expect(time.title).toMatch(/\d{4}/)
  expect(place.querySelector('[aria-live]')).toBeNull()
})
