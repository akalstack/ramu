import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { SCREEN_ERRORS, screenViewerProblem } from '@ramu/shared/screenViewerProblem'
import { ScreenProblem } from '../src/chat/ScreenProblem'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (value: string) => value }))

const render = (error: unknown, steps?: ('retry' | 'reconnect' | 'settings' | 'close')[]) =>
  renderToStaticMarkup(createElement(ScreenProblem, { problem: screenViewerProblem(error), onNext: () => {}, steps }))

it('shows a missing grant in plain words with Open settings, never the tool’s output', () => {
  const html = render(new Error('Command failed: /usr/sbin/screencapture -x\ncould not create image from display'))
  expect(html).toContain(SCREEN_ERRORS.capture)
  expect(html).not.toContain('screencapture')
  // The tool's words stay behind Details until asked for.
  expect(html).toContain('Details')
  expect(render(new Error(SCREEN_ERRORS.screenRecording))).toContain('Open settings')
})

it('offers only the steps its place can take', () => {
  const html = render(new Error(SCREEN_ERRORS.capture), ['settings', 'reconnect'])
  expect(html).toContain(SCREEN_ERRORS.capture)
  expect(html).not.toContain('Retry')
  expect(render(new Error('Connection lost before the host answered'))).toContain('Reconnect')
})
