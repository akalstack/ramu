import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blockedText,
  controlState,
  controlStateText,
  frameLayout,
  pagePoint,
  pageRect,
  panView,
  pinchView,
  profileLabel,
  readableView,
  revealView,
  viewerMessage,
} from '../src/runtime/browserViewerState.ts'

const tab = (over = {}) => ({ controller: 'human', paused: false, generation: 3, inputReady: true, ...over })
const context = (over = {}) => ({ online: true, active: true, ownedGeneration: 3, ...over })

test('names the kind of profile and whether sign-ins are shared', () => {
  assert.match(profileLabel('temporary'), /not shared/)
  assert.match(profileLabel('default'), /Default profile · shared/)
  assert.match(profileLabel('5b2f0a34-1111-4111-8111-111111111111'), /Named profile · shared/)
})

test('control state never implies control the phone does not hold', () => {
  assert.equal(controlState(tab(), context()), 'you')
  assert.equal(controlState(tab({ inputReady: false }), context()), 'settling')
  assert.equal(controlState(tab({ generation: 2 }), context()), 'elsewhere')
  assert.equal(controlState(tab({ controller: 'none' }), context()), 'free')
  assert.equal(controlState(tab({ controller: 'agent' }), context()), 'agent')
  assert.equal(controlState(tab(), context({ ownedGeneration: null })), 'elsewhere')
})

test('a disconnect, background or offline host takes priority and is never handed back automatically', () => {
  assert.equal(controlState(tab({ paused: true }), context()), 'reconnecting')
  assert.equal(controlState(tab({ paused: true, controlledHere: false }), context()), 'elsewhere')
  assert.equal(controlState(tab(), context({ active: false })), 'backgrounded')
  assert.equal(controlState(tab({ paused: true }), context({ online: false })), 'offline')
})

test('the words are the desktop’s, and a free page says nothing', () => {
  assert.equal(controlStateText('agent'), 'Agent is using this page')
  assert.equal(controlStateText('you'), "You're using this page")
  assert.equal(controlStateText('elsewhere'), 'In use on another device')
  assert.equal(controlStateText('reconnecting'), 'Reconnecting…')
  assert.equal(controlStateText('free'), null)
  assert.equal(blockedText('agent'), 'Agent is using this page')
  assert.equal(blockedText('free'), null)
})

test('turns host refusals into a next step', () => {
  assert.match(
    viewerMessage(
      'Browser viewing is not granted for this device and thread. Ask the owning host to grant it in Browser settings.',
    ),
    /Ask the owner of that computer/,
  )
  assert.match(viewerMessage('Pair this device before requesting browser viewing.'), /Pair this phone/)
  assert.equal(viewerMessage('Wait before requesting another browser frame.'), 'Refreshing…')
  assert.match(viewerMessage('This page is too large to stream. Make the page smaller and try again.'), /too large/)
  assert.equal(viewerMessage('Something else'), 'Something else')
})

import { frameGesture, framePoint, frameScroll } from '../src/runtime/browserViewerState.ts'

test('a touch maps through the real frame aspect, not a fixed 4:3', () => {
  assert.deepEqual(framePoint(100, 100, 200, 2), { x: 0.5, y: 1 })
  assert.deepEqual(framePoint(500, -5, 200, 2), { x: 1, y: 0 })
})
const frame = { width: 200, aspect: 2, pageWidth: 400 }
const at = { x: 50, y: 25, dx: 0, dy: 0, ms: 80, afterTapMs: null }
test('a short touch clicks, a quick second one double-clicks, a held one right-clicks', () => {
  assert.deepEqual(frameGesture(at, frame), { kind: 'click', x: 0.25, y: 0.25, button: 'left', clickCount: 1 })
  assert.equal(frameGesture({ ...at, afterTapMs: 200 }, frame).clickCount, 2)
  assert.equal(frameGesture({ ...at, afterTapMs: 900 }, frame).clickCount, 1)
  assert.equal(frameGesture({ ...at, ms: 700 }, frame).button, 'right')
})
test('dragging scrolls the page with the finger, scaled to the page and bounded', () => {
  assert.deepEqual(frameGesture({ ...at, dy: -50 }, frame), { kind: 'scroll', x: -0, y: 100, at: { x: 0.25, y: 0.25 } })
  assert.equal(frameGesture({ ...at, dy: 9999 }, frame).y, -2000)
})

test('a drag scrolls the page under the finger: its start point rides along as a fraction of the frame', () => {
  assert.deepEqual(frameScroll(0, -10, frame, { x: 150, y: 50 }).at, { x: 0.75, y: 0.5 })
  assert.equal('at' in frameScroll(0, -10, frame), false)
})

test('live drag deltas preserve displacement across moves and release without repeating the whole gesture', () => {
  const moves = [-20, -55, -80]
  let previous = 0,
    total = 0
  for (const dy of moves) {
    total += frameScroll(0, dy - previous, frame).y
    previous = dy
  }
  assert.equal(total, 160)
  assert.equal(Math.abs(frameScroll(0, -80 - previous, frame).y), 0)
})

test('the header names a tab by title, then host, then address', async () => {
  const { tabTitle } = await import('../src/runtime/browserViewerState.ts')
  assert.equal(tabTitle(undefined), 'Browser')
  assert.equal(tabTitle({ title: ' Home Assistant ', url: 'http://192.168.1.36:8123/auth' }), 'Home Assistant')
  assert.equal(tabTitle({ title: '', url: 'http://192.168.1.36:8123/auth' }), '192.168.1.36:8123')
  assert.equal(tabTitle({ title: '', url: '' }), 'New tab')
  const say = (text) => `id:${text}`
  assert.equal(tabTitle({ title: 'Downloads', url: 'https://a.test' }, say), 'Downloads')
  assert.equal(tabTitle({ title: '', url: '' }, say), 'id:New tab')
})

test('the control strip offers a step only where there is one to take', async () => {
  const { controlAction } = await import('../src/runtime/browserViewerState.ts')
  assert.equal(controlAction('agent'), 'take')
  assert.equal(controlAction('free'), null)
  assert.equal(controlAction('elsewhere'), 'take')
  assert.equal(controlAction('reconnecting'), null)
  assert.equal(controlAction('you'), 'release')
  assert.equal(controlAction('settling'), 'release')
  assert.equal(controlAction('offline'), null)
  assert.equal(controlAction('backgrounded'), null)
})

test('the overflow menu lists only actions that work for this tab and browser', async () => {
  const { browserMenu } = await import('../src/runtime/browserViewerState.ts')
  assert.deepEqual(browserMenu({ hasTab: false, own: false, hostManaged: true, phonePage: true }), [
    'newTab',
    'searchEngine',
  ])
  assert.deepEqual(browserMenu({ hasTab: true, own: false, hostManaged: false, phonePage: false }), [
    'newTab',
    'searchEngine',
    'closeTab',
  ])
  assert.deepEqual(browserMenu({ hasTab: true, own: true, hostManaged: true, phonePage: true }), [
    'forward',
    'hardReload',
    'display',
    'newTab',
    'searchEngine',
    'openOnPhone',
    'upload',
    'downloads',
    'closeTab',
  ])
})

test('the page refits for a new width or the keyboard, never for small jitter', async () => {
  const { fitSize } = await import('../src/runtime/browserViewerState.ts')
  assert.deepEqual(fitSize({ width: 390.4, height: 640.2 }, null), { width: 390, height: 640 })
  assert.equal(fitSize({ width: 392, height: 620 }, { width: 390, height: 640 }), null)
  assert.deepEqual(fitSize({ width: 390, height: 330 }, { width: 390, height: 640 }), { width: 390, height: 330 })
  assert.deepEqual(fitSize({ width: 844, height: 300 }, { width: 390, height: 640 }), { width: 844, height: 300 })
  assert.equal(fitSize({ width: 100, height: 640 }, null), null)
  assert.deepEqual(fitSize({ width: 320, height: 210 }, { width: 320, height: 500 }), { width: 320, height: 210 })
})

test('zoom steps through the browser ladder and stops at its ends', async () => {
  const { zoomStep } = await import('../src/runtime/browserViewerState.ts')
  assert.equal(zoomStep(1, 1), 1.1)
  assert.equal(zoomStep(1, -1), 0.9)
  assert.equal(zoomStep(3, 1), 3)
  assert.equal(zoomStep(0.5, -1), 0.5)
  assert.equal(zoomStep(1.3, 1), 1.5)
})

test('the address field shows the site, not the whole address, until it is edited', async () => {
  const { addressLabel } = await import('../src/runtime/browserViewerState.ts')
  assert.equal(addressLabel('https://www.linkedin.com/signup/cold-join?session_redirect=%2Ffeed'), 'linkedin.com')
  assert.equal(addressLabel('http://localhost:5173/app'), 'localhost:5173')
  assert.equal(addressLabel('about:blank'), '')
  assert.equal(addressLabel(undefined), '')
  assert.equal(addressLabel('data:text/html,hi'), 'data:text/html,hi')
  assert.equal(addressLabel('not a url'), 'not a url')
})

test('a page laid out for the phone fills the width; a fixed-size page fits whole and centred', async () => {
  const { frameLayout } = await import('../src/runtime/browserViewerState.ts')
  // Fitted to the phone: full width from the top, even while the keyboard has shrunk the area.
  assert.deepEqual(frameLayout({ width: 390, height: 300 }, { width: 780, height: 1200 }, true), {
    width: 390,
    height: 600,
    top: 0,
  })
  // The desktop's own 1280×800 page on a tall area: whole width, centred instead of a strip above empty space.
  assert.deepEqual(frameLayout({ width: 390, height: 600 }, { width: 1280, height: 800 }, false), {
    width: 390,
    height: 243.75,
    top: 178,
  })
  // A tall page in a short area (keyboard up): scaled down to show it whole.
  const short = frameLayout({ width: 390, height: 300 }, { width: 390, height: 600 }, false)
  assert.equal(short.height, 300)
  assert.equal(short.width, 195)
  assert.equal(short.top, 0)
  assert.equal(frameLayout({ width: 0, height: 600 }, { width: 4, height: 3 }, false), null)
})

test('the toggle alone says who is in control unless the page will not take taps', async () => {
  const { quietControlState } = await import('../src/runtime/browserViewerState.ts')
  assert.equal(quietControlState('you'), true)
  assert.equal(quietControlState('free'), true)
  for (const state of ['agent', 'elsewhere', 'reconnecting', 'offline', 'backgrounded', 'settling'])
    assert.equal(quietControlState(state), false)
})

test('a browser failure shows the phone’s wording or a short message with one next step', async () => {
  const { viewerProblem } = await import('../src/runtime/browserViewerState.ts')
  assert.deepEqual(viewerProblem('Wait before requesting another browser frame.'), { text: 'Refreshing…', next: null })
  assert.equal(viewerProblem('That browser tab is closed.').next, 'reopen')
  assert.equal(viewerProblem('The browser viewer disconnected.').next, 'reconnect')
  assert.doesNotMatch(viewerProblem('TypeError: x is undefined').text, /TypeError/)
})

test('a touch maps to the page point under it, zoomed or not, and the bars around it to nothing', () => {
  const area = { width: 400, height: 600 }
  // A 1280×800 page on a phone: letterboxed, centred.
  const base = frameLayout(area, { width: 1280, height: 800 }, false)
  const fitted = pageRect(area, base, null)
  assert.deepEqual(fitted, { left: 0, top: 175, width: 400, height: 250 })
  assert.deepEqual(pagePoint({ x: 100, y: 300 }, fitted), { x: 0.25, y: 0.5 })
  assert.equal(pagePoint({ x: 100, y: 100 }, fitted), null)
  // Spread three times around a point: that page point stays between the fingers.
  const view = pinchView(base, fitted, { x: 100, y: 300 }, { x: 100, y: 300 }, 3)
  const zoomed = pageRect(area, base, view)
  assert.equal(zoomed.width, 1200)
  assert.deepEqual(pagePoint({ x: 100, y: 300 }, zoomed), { x: 0.25, y: 0.5 })
  // A finger's width on screen covers a third as much of the page.
  assert.ok(Math.abs(pagePoint({ x: 112, y: 300 }, zoomed).x - 0.26) < 1e-9)
})

test('zoom stops at five times, gives itself up at actual size, and never leaves a gap beside the page', () => {
  const area = { width: 400, height: 600 }
  const base = { width: 400, height: 250, top: 175 }
  const start = pageRect(area, base, null)
  const centre = { x: 200, y: 300 }
  assert.equal(pinchView(base, start, centre, centre, 20).zoom, 5)
  assert.equal(pinchView(base, start, centre, centre, 0.5), null)
  const far = pageRect(area, base, { zoom: 4, left: 500, top: -5000 })
  assert.deepEqual(far, { left: 0, top: -400, width: 1600, height: 1000 })
  const moved = panView(area, base, far, 50, 30)
  assert.deepEqual(moved.rest, { x: 50, y: 0 })
  assert.equal(moved.view.top, -370)
})

test('the field tapped stays in sight when the keyboard takes half the viewer', () => {
  const area = { width: 400, height: 600 }
  const base = { width: 400, height: 250, top: 175 }
  const view = { zoom: 3, left: -400, top: -75 }
  const point = { x: 0.5, y: 0.6 }
  const low = { width: 400, height: 300 }
  const revealed = revealView(low, base, view, point)
  const rect = pageRect(low, base, revealed)
  assert.equal(rect.top + point.y * rect.height, 252)
  // Already in sight: left where the person put it.
  assert.equal(revealView(area, base, view, { x: 0.5, y: 0.5 }), view)
})

test('typing into a small field on a desktop-width page zooms to it; a page laid out for the phone stays', () => {
  const area = { width: 400, height: 500 }
  const base = { width: 400, height: 250, top: 125 }
  const view = readableView(area, base, 1280, { x: 0.5, y: 0.5 })
  assert.equal(view.zoom, 3.2)
  const rect = pageRect(area, base, view)
  assert.deepEqual([rect.left + rect.width / 2, rect.top + rect.height / 2], [200, 250])
  assert.equal(readableView(area, base, 390, { x: 0.5, y: 0.5 }), null)
})
