import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { agentPointer } from '@ramu/shared/agentPointer'

vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({}), useHostConnection: () => ({}) }))
vi.mock('../src/workspace/workspace', () => ({ onHostEvent: () => () => {} }))
const { AgentOutline, AgentPointerLayer, pictureBox, pointTransform } = await import('../src/chat/AgentPointer')

const picture = { width: 1600, height: 1000 }
const draw = (pointer: ReturnType<typeof agentPointer>, size: typeof picture | null = picture) =>
  renderToStaticMarkup(createElement(AgentPointerLayer, { pointer, picture: size }))

it('fits the pointer’s layer to the picture and places it by shares, so no size or zoom moves it off', () => {
  expect(pictureBox(picture)).toEqual({ width: 'min(100cqw, 160cqh)', aspectRatio: '1600 / 1000' })
  expect(pointTransform({ x: 0.25, y: 0.5 })).toBe('translate(25%, 50%)')
})

it('takes no clicks and shows nothing without a pointer or a picture', () => {
  const shown = draw(agentPointer({ x: 0.25, y: 0.5 }))
  expect(shown).toContain('pointer-events-none')
  expect(shown).toContain('translate(25%, 50%)')
  expect(draw(null)).toBe('')
  expect(draw(agentPointer({ x: 0.25, y: 0.5 }), null)).toBe('')
})

it('draws no second pointer over a picture that has the real one', () => {
  const spans = (html: string) => html.match(/<span/g)?.length
  expect(spans(draw(agentPointer({ x: 0.5, y: 0.5, press: true })))).toBe(2)
  expect(spans(draw(agentPointer({ x: 0.5, y: 0.5, press: true }, true)))).toBe(1)
})

it('has the accent of the theme, as the status and the line around the picture do', () => {
  expect(draw(agentPointer({ x: 0.5, y: 0.5, press: true })).match(/var\(--accent\)/g)).toHaveLength(2)
  const outline = renderToStaticMarkup(createElement(AgentOutline, { picture }))
  expect(outline).toContain('pointer-events-none')
  expect(outline).toContain('outline-brand')
  expect(outline).toContain('min(100cqw, 160cqh)')
  expect(renderToStaticMarkup(createElement(AgentOutline, { picture: null }))).toBe('')
})
