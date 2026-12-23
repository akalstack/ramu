// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/dialog'

// How the shared dialog opens and closes. jsdom draws nothing, so the animations asked for are recorded and finished by
// the test, and `getComputedStyle` answers with the pose a test puts on the element.

interface Played {
  element: HTMLElement
  frames: Keyframe[]
  duration: number
  finish: () => void
}
let played: Played[] = []
let reduced = false

beforeEach(() => {
  played = []
  reduced = false
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  Element.prototype.animate = function (this: HTMLElement, frames, options) {
    const animation = new EventTarget()
    played.push({
      element: this,
      frames: frames as Keyframe[],
      duration: (options as KeyframeAnimationOptions).duration as number,
      finish: () => animation.dispatchEvent(new Event('finish')),
    })
    return animation as Animation
  }
  Element.prototype.moveBefore = function (this: Element, node: Node, before: Node | null) {
    this.insertBefore(node, before)
  } as Element['moveBefore']
})
afterEach(() => {
  cleanup()
  for (const { finish } of played) finish()
  document.documentElement.removeAttribute('data-keyboard-action')
  vi.unstubAllGlobals()
})

/** A button that opens a dialog; `kept` leaves the dialog in place with `open={false}`, else its parent drops it. */
function Page({
  kept = false,
  children,
  ...content
}: {
  kept?: boolean
  quick?: boolean
  large?: boolean
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const dialog = createElement(
    Dialog,
    { open, onOpenChange: setOpen },
    createElement(DialogContent, content, createElement(DialogTitle, null, 'Rename'), children ?? 'Name'),
  )
  return createElement(
    'main',
    null,
    createElement('button', { onClick: () => setOpen(true) }, 'Open'),
    kept || open ? dialog : null,
  )
}
const openIt = async () => {
  const button = screen.getByText('Open')
  button.focus()
  await act(async () => void fireEvent.click(button))
  return button
}
const closeIt = () => act(async () => void fireEvent.keyDown(document.activeElement!, { key: 'Escape' }))
const fading = () => document.querySelector<HTMLElement>('[data-leaving-dialog]')
const popupMoves = () => played.filter(({ element }) => element.dataset.slot === 'dialog-content')

for (const kept of [false, true])
  it(`plays its closing when its parent ${kept ? 'sets open to false' : 'stops drawing it'}`, async () => {
    render(createElement(Page, { kept }))
    await openIt()
    expect(popupMoves()).toHaveLength(1)
    expect(popupMoves()[0]!.frames.map(({ opacity, scale }) => [opacity, scale])).toEqual([
      ['0', '0.98'],
      ['1', '1'],
    ])
    await closeIt()
    // Gone for the person and for the app at once; its elements only fade.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fading()!.textContent).toContain('Name')
    expect(fading()!.inert).toBe(true)
    const [opening, closing] = popupMoves()
    expect(closing!.frames.at(-1)).toMatchObject({ opacity: '0', scale: '0.98' })
    expect(closing!.duration).toBeLessThan(opening!.duration)
    closing!.finish()
    expect(fading()).toBeNull()
  })

it('gives focus back when closing starts', async () => {
  render(createElement(Page, { children: createElement('input', { 'aria-label': 'Name' }) }))
  const button = await openIt()
  await waitFor(() => expect(document.activeElement).not.toBe(button))
  screen.getByLabelText('Name').focus()
  await closeIt()
  expect(fading()).not.toBeNull()
  expect(document.activeElement).toBe(button)
})

it('turns around from where it is, closing while it opens and opening while it closes', async () => {
  render(createElement(Page))
  await openIt()
  Object.assign(screen.getByRole('dialog').style, { opacity: '0.4', scale: '0.99' })
  await closeIt()
  expect(popupMoves()[1]!.frames[0]).toMatchObject({ opacity: '0.4', scale: '0.99' })
  Object.assign(popupMoves()[1]!.element.style, { opacity: '0.2', scale: '0.985' })
  await openIt()
  expect(popupMoves()[2]!.frames[0]).toMatchObject({ opacity: '0.2', scale: '0.985' })
  // One dialog on the page, never the old one fading beside the new one.
  expect(fading()).toBeNull()
  expect(document.querySelectorAll('[data-slot="dialog-content"]')).toHaveLength(1)
  for (let n = 0; n < 5; n += 1) {
    await closeIt()
    await openIt()
  }
  expect(document.querySelectorAll('[data-slot="dialog-content"]')).toHaveLength(1)
})

it('does not stay on the page when its animation never ends', async () => {
  render(createElement(Page))
  await openIt()
  await closeIt()
  await waitFor(() => expect(fading()).toBeNull())
})

it('only fades with Reduce Motion, and quicker', async () => {
  reduced = true
  render(createElement(Page, { large: true }))
  await openIt()
  await closeIt()
  expect(popupMoves()).toHaveLength(2)
  for (const { frames, duration } of popupMoves()) {
    expect(frames.map(({ scale }) => scale)).toEqual(['1', '1'])
    expect(frames.map(({ transform }) => transform)).toEqual(['none', 'none'])
    expect(duration).toBeLessThan(100)
  }
})

it('shows and hides a quick list at once for a key, and any other dialog with its motion', async () => {
  document.documentElement.setAttribute('data-keyboard-action', '')
  const quick = render(createElement(Page, { quick: true }))
  await openIt()
  await closeIt()
  expect(played).toEqual([])
  expect(fading()).toBeNull()
  quick.unmount()
  render(createElement(Page))
  await openIt()
  expect(popupMoves()).toHaveLength(1)
})

it('closes a confirmation the same way', async () => {
  const view = render(
    createElement(
      AlertDialog,
      { open: true },
      createElement(AlertDialogContent, null, createElement(AlertDialogTitle, null, 'Delete it?')),
    ),
  )
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeNull())
  view.unmount()
  expect(fading()!.textContent).toBe('Delete it?')
})
