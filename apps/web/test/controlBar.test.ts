import { createElement } from 'react'
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { controlBar, type ControlHolder } from '@ramu/shared/control/status'
import { ControlBar, ScreenHeader } from '../src/views/ControlBar'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key]!),
}))

const draw = (
  holder: ControlHolder,
  over: { turn?: boolean; nudged?: boolean; words?: 'status' | 'short' | 'dot' | 'brief' } = {},
) =>
  renderToStaticMarkup(
    createElement(ControlBar, {
      bar: controlBar({ holder, thing: 'page', turn: over.turn ?? true, mayUse: true }),
      nudged: over.nudged ?? false,
      busy: false,
      words: over.words,
      onTake() {},
      onRelease() {},
    }),
  )
const buttons = (html: string) => html.match(/<button/g)?.length ?? 0

it('is one status and at most one button, a real one with its word always in it', () => {
  expect(buttons(draw('free'))).toBe(0)
  expect(buttons(draw('reconnecting'))).toBe(0)
  expect(buttons(draw('you', { turn: false }))).toBe(0)
  for (const holder of ['agent', 'elsewhere', 'you'] as const) {
    const html = draw(holder, { nudged: true })
    expect(buttons(html)).toBe(1)
    // In a narrow pane the status gets short; the button is never cut to its icon.
    const button = html.slice(html.indexOf('<button'))
    expect(button).toContain(holder === 'you' ? 'Let agent continue' : 'Take over')
    expect(button).not.toContain('sr-only')
    expect(button).not.toContain('tabindex="-1"')
  }
})

it('says less in a narrower bar, with the whole of it in the tooltips', () => {
  const words = (words: 'status' | 'short' | 'dot' | 'brief') => draw('you', { words })
  expect(words('status')).toMatch(/truncate">You&#x27;re using this page</)
  expect(words('short')).toMatch(/truncate">You</)
  for (const narrow of [words('dot'), words('brief')]) {
    expect(narrow).not.toContain('truncate')
    expect(narrow).toContain('title="You&#x27;re using this page"')
  }
  expect(words('dot')).toMatch(/>Let agent continue<\/button>/)
  expect(words('brief')).toMatch(/aria-label="Let agent continue" title="Let agent continue"[^>]*>Continue<\/button>/)
})

it('tells a screen reader the full status, and once more only when a click was refused', () => {
  const quiet = draw('agent')
  expect(quiet).toMatch(/role="status"[^>]*>Agent is using this page</)
  expect(quiet).not.toContain('role="alert"')
  const nudged = draw('agent', { nudged: true })
  expect(nudged.match(/role="alert"/g)).toHaveLength(1)
  // What is drawn for the eye is not read a second time.
  expect(nudged).toMatch(/aria-hidden="true" title="Agent is using this page"/)
})

const header = (bar: ReturnType<typeof controlBar>, detail?: string) =>
  renderToStaticMarkup(
    createElement(ScreenHeader, { name: 'iPhone 17 Pro Max', detail, bar, nudged: false, children: null }),
  )
const device = (over: Partial<Parameters<typeof controlBar>[0]> = {}) =>
  controlBar({ holder: 'agent', thing: 'device', turn: true, mayUse: true, ...over })

it('shows what the agent does to the eye, and tells a screen reader only who has it', () => {
  const html = header(device({ doing: { kind: 'press', name: 'Sign in' } }), 'iOS 27.2')
  expect(html).toMatch(/role="status"[^>]*>Agent is using this device</)
  expect(html).toContain('title="Agent is tapping Sign in"')
  expect(html.match(/Agent is tapping Sign in/g)).toHaveLength(2)
  expect(html.match(/iOS 27\.2/g)).toHaveLength(1)
})

it('marks each kind of status by shape, and the agent’s dot rests with reduced motion', () => {
  const agent = header(device())
  expect(agent).toContain('data-tone="agent"')
  expect(agent).toContain('motion-safe:animate-pulse')
  expect(agent).not.toMatch(/[" ]animate-pulse/)
  const other = header(device({ holder: 'elsewhere' }))
  expect(other).toContain('data-tone="still"')
  expect(other).not.toContain('animate-pulse')
  expect(header(device({ connecting: 'Connecting…' }))).toMatch(/<svg[^>]*spin/)
  expect(header(device({ error: 'Not available' }))).toContain('data-tone="error"')
})

it('has no second line on a free screen, in a header as high as before', () => {
  const free = header(device({ holder: 'free' }))
  expect(free).not.toContain('data-tone')
  expect(free).toContain('min-h-10')
  expect(header(device())).toContain('min-h-10')
})
