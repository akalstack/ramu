import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { MessageActions } from '../src/views/agent/components/MessageActions'
import { ROW_FOOT_CLASS, SENT_MESSAGE_CLASS, TURN_CLASS } from '../src/views/agent/styles'

const css = readFileSync(new URL('../src/chat.css', import.meta.url), 'utf8')
/** A Tailwind spacing step in pixels. */
const px = (classes: string, name: string) =>
  Number(classes.match(new RegExp(`(?:^|[ :])${name}-(\\d+)(?= |$)`))![1]) * 4
const actionsClasses = (latest: boolean) =>
  renderToStaticMarkup(createElement(MessageActions, { latest })).match(/class="([^"]*)"/)![1]!
/** How far the row of actions under a message reaches into the space below, by the rule its place in the turn matches. */
const pulled = (selector: string) => {
  const at = css.indexOf(selector)
  expect(at).toBeGreaterThan(-1)
  return Number(css.slice(at).match(/margin-bottom: -(\d+)px/)![1])
}
const height = px(actionsClasses(false), 'h')

it('shows the actions under a message without changing any size', () => {
  const classes = actionsClasses(false).split(/\s+/)
  const shows = classes.filter((name) => /hover|focus|expanded/.test(name))
  expect(shows.length).toBeGreaterThan(0)
  expect(shows.every((name) => name.endsWith(':opacity-100'))).toBe(true)
  expect(px(actionsClasses(true), 'h')).toBe(height)
})

it('keeps the actions inside the space under the message, clear of what comes next', () => {
  const foot = px(ROW_FOOT_CLASS, 'pb')
  const mid = pulled(':is(.turn > *):has(~ :not(:empty))')
  const end = pulled(':is(.turn:not([data-open-end]) > *)')
  // From the end of a reply to the next sent message, and from a sent message to what follows it in its turn.
  expect(height - end + foot + px(SENT_MESSAGE_CLASS, 'mt')).toBe(32)
  expect(height - mid + px(TURN_CLASS, 'gap')).toBe(24)
  expect(foot).toBeGreaterThanOrEqual(height)
  expect(height - mid + px(TURN_CLASS, 'gap')).toBeGreaterThanOrEqual(height)
})

it('gives the status line the place the actions of the finished reply take', () => {
  // What a running turn leaves out of its foot is the line's own height, so the end of the turn moves nothing.
  expect(px(TURN_CLASS, '-mb')).toBe(height)
})
