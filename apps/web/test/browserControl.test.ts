import { createElement } from 'react'
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'
import { BrowserControl } from '../src/views/BrowserControl'

vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))

const draw = (over: Partial<BrowserTabInfo>, allowed = true) =>
  renderToStaticMarkup(
    createElement(BrowserControl, {
      tab: { controller: 'none', paused: false, ...over } as BrowserTabInfo,
      allowed,
      busy: false,
      onTake() {},
      onRelease() {},
    }),
  )

it('says who has the page, and offers Take over only while someone else really has it', () => {
  const free = draw({ free: true })
  expect(free).not.toMatch(/Take over|using|Let the agent/)
  const agent = draw({ controller: 'agent' })
  expect(agent).toContain('Agent is using this page')
  expect(agent).toContain('Take over')
  const elsewhere = draw({ controller: 'human', controlledHere: false })
  expect(elsewhere).toContain('In use on another device')
  expect(elsewhere).toContain('Take over')
  const mine = draw({ controller: 'human', controlledHere: true })
  expect(mine).toContain('using this page')
  expect(mine).toContain('Let the agent continue')
  expect(mine).not.toContain('Take over')
  const back = draw({ controller: 'human', controlledHere: false, paused: true, pausedHere: true })
  expect(back).toContain('Reconnecting…')
  expect(back).not.toContain('Take over')
})

it('only tells a device that may just watch', () => {
  expect(draw({ controller: 'agent' }, false)).not.toContain('<button')
})
