// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { createElement as h } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { WholeWindow } from '../src/interactive/WholeWindow'

let app: HTMLElement
afterEach(() => {
  cleanup()
  app.remove()
})

function card() {
  app = document.body.appendChild(document.createElement('div'))
  app.id = 'root'
  const onClose = vi.fn()
  const view = (open: boolean) =>
    h(WholeWindow, { open, onClose, className: 'my-1.5', children: h('section', null, h('iframe')) })
  const { rerender, unmount } = render(view(false), { container: app })
  return { onClose, show: (open: boolean) => rerender(view(open)), unmount }
}

it('moves the same element out of the app and back, with the app behind it out of reach', () => {
  const { show } = card()
  const frame = app.querySelector('iframe')
  expect(frame).not.toBeNull()
  show(true)
  expect(app.querySelector('iframe')).toBeNull()
  expect(document.querySelector('body > [data-whole-window] iframe')).toBe(frame)
  expect(app.hasAttribute('inert')).toBe(true)
  show(false)
  expect(app.querySelector('iframe')).toBe(frame)
  expect(app.hasAttribute('inert')).toBe(false)
  expect(document.querySelector('[data-whole-window]')).toBeNull()
})

it('closes on Escape, after a menu that is open over it, and keeps the key from the app', () => {
  const { show, onClose } = card()
  const behind = vi.fn()
  document.addEventListener('keydown', behind)
  show(true)
  const menu = document.body.appendChild(document.createElement('div'))
  menu.setAttribute('role', 'menu')
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  menu.remove()
  behind.mockClear()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(onClose).toHaveBeenCalledOnce()
  expect(behind).not.toHaveBeenCalled()
  document.removeEventListener('keydown', behind)
})

it('leaves nothing over the app when what holds it goes away', () => {
  const { show, unmount } = card()
  show(true)
  unmount()
  expect(document.querySelector('[data-whole-window], [aria-hidden]')).toBeNull()
  expect(app.hasAttribute('inert')).toBe(false)
})
