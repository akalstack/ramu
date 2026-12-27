// @vitest-environment jsdom
import { createElement, createRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ARTIFACT_PICKER, pickWords, type ArtifactPick, type PickCommand } from '@ramu/shared/artifactPicker'
import { besideElement } from '../src/pages/besideElement'
import { PickedElementBox } from '../src/pages/PickedElementBox'

/** Each element's box, from its `data-box`, since nothing is laid out here. */
const place = function (this: Element) {
  const [x = 0, y = 0, width = 0, height = 0] = (this.getAttribute('data-box') ?? '').split(' ').map(Number)
  return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON() {} } as DOMRect
}
let frames: FrameRequestCallback[] = []
const draw = () => frames.splice(0).forEach((frame) => frame(0))
let sent: Record<string, unknown>[] = []
let command: (value: PickCommand) => void
const start = () => command({ action: 'on', words: pickWords((word) => word), accent: '#7c5cff' })
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!
const press = (target: Element, x = 5, y = 5) => {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
    target.dispatchEvent(
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }), {
        isPrimary: true,
      }),
    )
}
const last = () => sent.at(-1) as { picked?: ArtifactPick; box?: unknown; cleared?: true; off?: true }

beforeEach(() => {
  sent = []
  frames = []
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(place)
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  Element.prototype.scrollIntoView = () => {}
  document.body.innerHTML = `<div class="card" data-box="0 0 200 100"><div class="wrap" data-box="0 0 200 100">
    <p data-box="10 10 100 20">One</p><button id="save" data-box="10 40 60 30"><span data-box="20 45 30 20">Save</span></button>
  </div></div><div class="card" data-box="0 120 200 100"><p data-box="10 130 100 20">Two</p></div>`
  command = new Function('send', `${ARTIFACT_PICKER};return pickCommand`)((_type: string, value: never) =>
    sent.push(value),
  ) as typeof command
})
afterEach(() => {
  command({ action: 'off' })
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('selects the button that was clicked, and the button never hears of it', () => {
  const heard = vi.fn()
  for (const type of ['pointerdown', 'mousedown', 'click']) $('#save').addEventListener(type, heard)
  start()
  press($('#save span'), 25, 50)
  expect(heard).not.toHaveBeenCalled()
  expect(sent).toHaveLength(1)
  expect(last().picked).toMatchObject({ kind: 'Button', selector: '#save', text: 'Save', wider: true })
  command({ action: 'off' })
  expect($('ramu-pick')).toBeNull()
  press($('#save'))
  expect(heard).toHaveBeenCalledTimes(3)
})

it('names one element even among look-alikes', () => {
  start()
  press($('.card:last-child p'), 15, 135)
  const { selector } = last().picked!
  expect([...document.querySelectorAll(selector)]).toEqual([$('.card:last-child p')])
})

it('goes to the part around it, past wrappers of the same size, and back again', () => {
  start()
  press($('#save'), 25, 50)
  command({ action: 'wider' })
  expect(last().picked!.path).toBe('div.card > div.wrap')
  // The card is exactly as large as its wrapper, so there is nothing larger to choose.
  expect(last().picked!.wider).toBe(false)
  command({ action: 'narrower' })
  expect(last().picked!.selector).toBe('#save')
})

it('follows the element when it moves, and says so once', () => {
  start()
  press($('#save'), 25, 50)
  draw()
  draw()
  expect(sent).toHaveLength(1)
  $('#save').setAttribute('data-box', '10 5 60 30')
  draw()
  draw()
  expect(sent).toHaveLength(2)
  expect(last().box).toEqual({ x: 10, y: 5, width: 60, height: 30 })
})

it('keeps the choice when the artifact draws the same part again, and lets go when it is gone', () => {
  start()
  press($('.card p'), 15, 15)
  $('.card').outerHTML = $('.card').outerHTML
  draw()
  expect(sent).toHaveLength(1)
  // Another element now stands in its place, which is not what the person chose.
  $('.card').remove()
  draw()
  expect(last()).toEqual({ cleared: true })
})

it('Escape lets go of the element, then ends picking', () => {
  start()
  press($('#save'), 25, 50)
  const escape = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  escape()
  expect(last()).toEqual({ cleared: true })
  expect($('ramu-pick')).not.toBeNull()
  escape()
  expect(last()).toEqual({ off: true })
  expect($('ramu-pick')).toBeNull()
})

it('chooses with the keyboard alone', () => {
  start()
  for (const key of ['ArrowDown', 'ArrowRight', 'Enter'])
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  expect(last().picked!.text).toBe('Two')
})

it('writes nothing into the artifact', () => {
  const before = document.body.innerHTML
  start()
  press($('#save'), 25, 50)
  draw()
  expect(document.body.innerHTML).toBe(before)
})

it('puts the edit box under, over or beside the element, and never over it while there is room', () => {
  const box = { width: 360, height: 90 }
  const stage = { width: 1_000, height: 700 }
  expect(besideElement({ x: 40, y: 50, width: 100, height: 30 }, stage, box)).toEqual({ left: 40, top: 90 })
  expect(besideElement({ x: 900, y: 650, width: 90, height: 30 }, stage, box)).toEqual({ left: 632, top: 550 })
  expect(besideElement({ x: 20, y: 10, width: 300, height: 680 }, stage, box)).toEqual({ left: 330, top: 10 })
  expect(besideElement({ x: 660, y: 10, width: 300, height: 680 }, stage, box)).toEqual({ left: 290, top: 10 })
  // It fills the view, or was scrolled out of it: the box stays in view at an edge.
  expect(besideElement({ x: 0, y: 0, width: 1_000, height: 700 }, stage, box)).toEqual({ left: 8, top: 602 })
  expect(besideElement({ x: 40, y: -300, width: 100, height: 30 }, stage, box)).toEqual({ left: 40, top: 8 })
  expect(besideElement({ x: 40, y: 1_500, width: 100, height: 30 }, stage, box)).toEqual({ left: 40, top: 602 })
})

it('says what is selected, moves the choice and sends only a written change', () => {
  const on = { onChange: vi.fn(), onStep: vi.fn(), onClear: vi.fn(), onSend: vi.fn() }
  const picked: ArtifactPick = {
    kind: 'Card',
    selector: '.card',
    path: 'div.card',
    text: 'Total 42',
    html: '',
    box: { x: 0, y: 0, width: 10, height: 10 },
    wider: true,
    narrower: false,
  }
  const props = { picked, stage: createRef<HTMLElement>(), sending: false, ...on }
  const { rerender } = render(createElement(PickedElementBox, { ...props, change: '' }))
  expect(screen.getByText('Card')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Select the larger part around it'))
  expect(on.onStep).toHaveBeenCalledWith('wider')
  fireEvent.click(screen.getByLabelText('Select a smaller part inside it'))
  expect(on.onStep).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByLabelText('Clear selection'))
  expect(on.onClear).toHaveBeenCalled()
  fireEvent.submit(document.querySelector('form')!)
  expect(on.onSend).not.toHaveBeenCalled()
  rerender(createElement(PickedElementBox, { ...props, change: 'Bigger' }))
  fireEvent.submit(document.querySelector('form')!)
  expect(on.onSend).toHaveBeenCalledTimes(1)
})
