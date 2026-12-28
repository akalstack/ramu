import { expect, it } from 'vitest'
import { browserViewerProblem, isControlRefusal } from '../src/browserViewerProblem'

it('gives each browser failure a short message and one next step', () => {
  expect(browserViewerProblem('That browser tab is closed.')).toEqual({ text: 'This tab was closed.', next: 'reopen' })
  // Who has the page is the control bar's to say, also in the words of an older host.
  for (const refusal of [
    'Take control before changing this page.',
    'Take over before changing this page.',
    'Browser control changed while waiting. Inspect the page again.',
  ])
    expect(isControlRefusal(refusal), refusal).toBe(true)
  expect(isControlRefusal('That browser tab is closed.')).toBe(false)
  expect(browserViewerProblem('The browser viewer disconnected.').next).toBe('reconnect')
  expect(browserViewerProblem('The browser connection is slow. Waiting for a fresh frame…').next).toBe('reconnect')
  expect(browserViewerProblem('Browser operation failed.')).toEqual({
    text: 'The page did not load. Try again.',
    next: 'retry',
  })
  expect(browserViewerProblem('The host browser is busy. Wait for its current operations.').next).toBe('retry')
})

it('never shows a raw error, and leaves permission refusals to their own controls', () => {
  expect(browserViewerProblem("TypeError: Cannot read properties of undefined (reading 'id')")).toEqual({
    text: 'The browser could not do that. Try again.',
    next: 'retry',
  })
  expect(browserViewerProblem('')).toEqual({ text: 'The browser could not do that. Try again.', next: 'retry' })
  expect(browserViewerProblem('Error: Use a width and height from 200 to 4000 pixels.')).toEqual({
    text: 'Use a width and height from 200 to 4000 pixels.',
    next: 'retry',
  })
  expect(browserViewerProblem('Browser viewing is not granted for this device and thread.').next).toBeNull()
})
