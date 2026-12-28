import { createElement } from 'react'
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { controlBar, type ControlHolder } from '@ramu/shared/control/status'
import { ControlBar } from '../src/views/ControlBar'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))

const draw = (holder: ControlHolder, over: { turn?: boolean; nudged?: boolean } = {}) =>
  renderToStaticMarkup(
    createElement(ControlBar, {
      bar: controlBar({ holder, thing: 'page', turn: over.turn ?? true, mayUse: true }),
      nudged: over.nudged ?? false,
      busy: false,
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

it('tells a screen reader the full status, and once more only when a click was refused', () => {
  const quiet = draw('agent')
  expect(quiet).toMatch(/role="status"[^>]*>Agent is using this page</)
  expect(quiet).not.toContain('role="alert"')
  const nudged = draw('agent', { nudged: true })
  expect(nudged.match(/role="alert"/g)).toHaveLength(1)
  // What is drawn for the eye is not read a second time.
  expect(nudged).toMatch(/aria-hidden="true" title="Agent is using this page"/)
})
