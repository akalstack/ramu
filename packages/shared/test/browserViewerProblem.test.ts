import { expect, it } from 'vitest'
import {
  browserViewerProblem,
  isControlRefusal,
  isReplacedLoad,
  loadedSince,
  plainBrowserError,
  unknownBrowserError,
} from '../src/browserViewerProblem'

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

const LOG = '\nCall log:\n  - navigating to "http://[::1]:4399/?key=s3cret", waiting until "domcontentloaded"\n'

it('says what a browser engine’s own error means, and what to do about it', () => {
  const at = 'http://[::1]:4399/docs?key=s3cret'
  // A reload does not say where it was going; an opened address does.
  for (const [error, address] of [
    [`page.reload: net::ERR_CONNECTION_REFUSED${LOG}`, at],
    [`page.goto: net::ERR_CONNECTION_REFUSED at ${at}${LOG}`, undefined],
    [`ERR_CONNECTION_REFUSED (-102) loading '${at}'`, undefined],
  ] as const) {
    const plain = plainBrowserError(error, address)
    expect(plain).toBe('Nothing answers at [::1]:4399. Is the server running?')
    expect(browserViewerProblem(plain!)).toEqual({
      text: 'Nothing answers at {0}. Is the server running?',
      values: { 0: '[::1]:4399' },
      next: 'retry',
    })
  }
  expect(browserViewerProblem(`page.reload: Timeout 15000ms exceeded.${LOG}`)).toEqual({
    text: 'The page took too long to answer. Try again.',
    next: 'retry',
  })
  expect(browserViewerProblem('This page stopped working. Reload it.').next).toBe('reload')
  // A host from before pages were replaced: only a new tab helps.
  for (const gone of [
    'page.reload: Target page, context or browser has been closed',
    `page.goBack: Protocol error (Page.getNavigationHistory): Not attached to an active page${LOG}`,
  ])
    expect(browserViewerProblem(gone).next, gone).toBe('reopen')
})

it('does not count a load that another one replaced as a failure', () => {
  expect(isReplacedLoad(`page.goto: net::ERR_ABORTED at http://a.test/${LOG}`)).toBe(true)
  expect(isReplacedLoad('page.goto: Navigation to "http://a.test/" is interrupted by another navigation')).toBe(true)
  expect(isReplacedLoad(plainBrowserError("ERR_ABORTED (-3) loading 'http://a.test/'")!)).toBe(true)
  expect(isReplacedLoad(`page.reload: Timeout 15000ms exceeded.${LOG}`)).toBe(false)
})

it('keeps an unknown error for the log, without the query, what was typed or the page’s own text', () => {
  expect(unknownBrowserError(`page.goto: Strange failure at http://a.test/p?key=s3cret#x${LOG}`)).toBe(
    'page.goto: Strange failure at http://a.test/p',
  )
  expect(unknownBrowserError('keyboard.press: Unknown key: "hunter2"')).toBe('keyboard.press: Unknown key: …')
  expect(unknownBrowserError('Browser page operation failed: TypeError: my private page {')).toBe(
    'Browser page operation failed',
  )
  expect(unknownBrowserError('That browser tab is closed.')).toBeNull()
})

it('puts a failure behind it once the tab loads another page', () => {
  const failed = { error: 'x' }
  expect(loadedSince(failed, { loads: 4 })).toBe(false)
  expect(loadedSince(failed, { loads: 4 })).toBe(false)
  expect(loadedSince(failed, { loads: 5 })).toBe(true)
  expect(loadedSince({ error: 'x' }, {})).toBe(false)
})

it('offers to set the browser up when setup failed, whatever the reason names', () => {
  for (const reason of [
    'Chromium installation did not finish. Check host storage and network access, then retry Setup.',
    'Chromium could not start with its sandbox enabled. Check host permissions and dependencies, then retry Setup.',
    'Chromium download could not start. Retry Setup on the owning host.',
  ])
    expect(browserViewerProblem(reason)).toEqual({ text: reason, next: 'setup' })
  const first = 'The browser is being set up on this host for the first time. Try again in a minute.'
  expect(browserViewerProblem(first)).toEqual({ text: first, next: 'retry' })
})
