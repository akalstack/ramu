import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  backdropOpacity,
  clampScale,
  detailScale,
  dismisses,
  doubleTapScale,
  fitBox,
  focalOffset,
  galleryOrder,
  imageExtension,
  imageSource,
  maxScale,
  pageAfterRelease,
  pageAtOffset,
  panLimit,
  restBox,
  settleZoom,
  splitPastEdge,
  zoomAt,
} from '../src/runtime/imageGallery.ts'

test('the viewer swipes through a thread’s images in reading order, each once', () => {
  const images = galleryOrder([
    { uri: 'b.png', row: 4, seq: 0 },
    { uri: 'a.png', row: 1, seq: 1 },
    { uri: 'c.png', row: 1, seq: 0 },
    // The same picture drawn again further down keeps its first place.
    { uri: 'c.png', row: 9, seq: 0 },
  ])
  assert.deepEqual(
    images.map((image) => image.uri),
    ['c.png', 'a.png', 'b.png'],
  )
})

test('double tap zooms in from fit and back out once zoomed', () => {
  assert.equal(doubleTapScale(1), 2.5)
  assert.equal(doubleTapScale(3), 1)
  // A long page goes straight to filling the screen's width, and can still be zoomed past it.
  assert.equal(doubleTapScale(1, 8), 8)
  assert.equal(maxScale(8), 16)
  assert.equal(maxScale(1), 5)
  // A screenshot with few pixels to spare zooms only so far past them, and still at least to a double tap's zoom.
  assert.equal(maxScale(1, 1.2), 3)
  assert.equal(maxScale(1, 0.5), 2.5)
})

test('a zoomed image pans only as far as it overhangs the screen', () => {
  assert.equal(panLimit(400, 400, 1), 0)
  assert.equal(panLimit(400, 400, 2), 200)
  // A short image zoomed a little still fits top to bottom, so it cannot move up or down.
  assert.equal(panLimit(200, 800, 2), 0)
})

test('a drag down closes the viewer when far or quick enough, fading the backdrop as it goes', () => {
  assert.equal(dismisses(50, 100, 800), false)
  assert.equal(dismisses(160, 0, 800), true)
  assert.equal(dismisses(40, 1200, 800), true)
  assert.equal(backdropOpacity(0, 800), 1)
  assert.ok(backdropOpacity(240, 800) < 1)
  assert.equal(backdropOpacity(-50, 800), 1)
})

test('share and save find each image’s file the way it is held', () => {
  assert.equal(imageSource('data:image/png;base64,AAA'), 'data')
  assert.equal(imageSource('https://host/x.png'), 'remote')
  assert.equal(imageSource('file:///tmp/x.jpg'), 'local')
  assert.equal(imageExtension('data:image/jpeg;base64,AAA'), 'jpg')
  assert.equal(imageExtension('https://host/shot.webp?t=1'), 'webp')
  assert.equal(imageExtension('ph://ABC'), 'png')
})

test('a zoom settles back between fit and the closest zoom', () => {
  assert.equal(clampScale(0.6), 1)
  assert.equal(clampScale(2.5), 2.5)
  assert.equal(clampScale(6), 5)
})

test('an image rests whole between the bars and inside the notch, upright or on its side', () => {
  // Upright: the taller of the two bars is kept clear at both ends, so the picture stays centred.
  assert.deepEqual(restBox({ width: 402, height: 874 }, { top: 111, bottom: 98, left: 0, right: 0 }), {
    width: 402,
    height: 652,
  })
  // On its side the bars still never cover it, and the notch's side is kept clear at both.
  assert.deepEqual(restBox({ width: 874, height: 402 }, { top: 52, bottom: 85, left: 62, right: 62 }), {
    width: 750,
    height: 232,
  })
  assert.deepEqual(restBox({ width: 10, height: 10 }, { top: 52, bottom: 85, left: 0, right: 0 }), {
    width: 10,
    height: 1,
  })
})

test('a zoomed image is drawn at its own detail, within what the phone can hold', () => {
  assert.equal(detailScale(1_200, 900), 1_200 / 900)
  // A picture smaller than its place has no more detail to show.
  assert.equal(detailScale(300, 900), 1)
  assert.equal(detailScale(12_000, 900), 4)
  assert.equal(detailScale(0, 900), 1)
})

test('a pinch keeps the point between the fingers under them as the image grows and they move', () => {
  // Fingers 100 to the right of centre on an image at fit: doubling moves the image 100 left to keep that point.
  assert.equal(focalOffset(0, 100, 100, 1, 2), -100)
  // The fingers moving 30 to the right while pinching carry the image with them.
  assert.equal(focalOffset(0, 100, 130, 1, 2), -70)
  // At the same zoom a moving focal point simply pans.
  assert.equal(focalOffset(-40, 0, 25, 3, 3), -15)
})

test('a double tap zooms in on the spot tapped, as far as the image edges allow', () => {
  const fit = { width: 400, height: 300 }
  const view = { width: 400, height: 800 }
  assert.deepEqual(zoomAt({ x: 0, y: 0 }, 2.5, fit, view), { scale: 2.5, x: 0, y: 0 })
  const zoomed = zoomAt({ x: 100, y: 50 }, 2.5, fit, view)
  assert.equal(zoomed.x, -150)
  // 300 × 2.5 = 750 still fits the screen's 800, so the image stays centred top to bottom.
  assert.ok(zoomed.y === 0)
  // A tap at the very edge stops where the image's edge meets the screen's.
  assert.equal(zoomAt({ x: 200, y: 0 }, 2.5, fit, view).x, -panLimit(400, 400, 2.5))
})

test('a pinch let go comes back within bounds around the fingers, or all the way to fit', () => {
  const fit = { width: 400, height: 300 }
  const view = { width: 400, height: 800 }
  assert.deepEqual(settleZoom({ scale: 0.7, x: 30, y: -20 }, { x: 0, y: 0 }, fit, view), { scale: 1, x: 0, y: 0 })
  // Past the closest zoom it shrinks back around the fingers rather than the centre.
  const back = settleZoom({ scale: 6, x: -300, y: 0 }, { x: 100, y: 0 }, fit, view, 5)
  assert.equal(back.scale, 5)
  assert.equal(back.x, focalOffset(-300, 100, 100, 6, 5))
  // A zoom moved past an edge comes back to it.
  assert.deepEqual(settleZoom({ scale: 2, x: 900, y: 50 }, { x: 0, y: 0 }, fit, view), { scale: 2, x: 200, y: 0 })
})

test('a zoomed image moves to its edge and only what goes past it turns the page', () => {
  assert.deepEqual(splitPastEdge(80, 100), { offset: 80, past: 0 })
  assert.deepEqual(splitPastEdge(-160, 100), { offset: -100, past: -60 })
  assert.deepEqual(splitPastEdge(30, 0), { offset: 0, past: 30 })
})

test('a swipe turns the page when it went halfway or was flicked, never past the ends', () => {
  // Page 1 of 3 is at -400 on a 400 wide screen.
  assert.equal(pageAfterRelease(-400 + 50, 3, 50, 0, 400), 1)
  assert.equal(pageAfterRelease(-400 - 250, 3, -250, 0, 400), 2)
  assert.equal(pageAfterRelease(-400 - 40, 3, -40, -800, 400), 2)
  assert.equal(pageAfterRelease(-400 + 40, 3, 40, 800, 400), 0)
  // A flick back the other way keeps the page.
  assert.equal(pageAfterRelease(-400 - 120, 3, -120, 800, 400), 1)
  assert.equal(pageAfterRelease(300, 3, 300, 900, 400), 0)
  assert.equal(pageAfterRelease(-800 - 300, 3, -300, -900, 400), 2)
})

test('a swipe that starts while the last one is settling chains from where the strip is', () => {
  // The strip is 60% of the way to page 1: the title already shows it, and a flick on carries it there, not back to 0.
  assert.equal(pageAtOffset(-240, 3, 400), 1)
  assert.equal(pageAfterRelease(-240 - 80, 3, -80, -900, 400), 1)
  // A slow drag that has not passed halfway lets the previous swipe's target stand only if the finger says so.
  assert.equal(pageAtOffset(-190, 3, 400), 0)
  assert.equal(pageAfterRelease(-190 - 20, 3, -20, -900, 400), 1)
  // Dragged past halfway and flicked the same way, it turns once, not twice.
  assert.equal(pageAfterRelease(-240, 3, -240, -900, 400), 1)
  // Back to a page it passed: a flick the other way returns to it.
  assert.equal(pageAfterRelease(-240 + 60, 3, 60, 900, 400), 0)
  // A second flick as the strip passes page 1 (already in the title) goes on to page 2, then 3 once that is passed.
  assert.equal(pageAfterRelease(-410 - 30, 5, -30, -900, 400), 2)
  assert.equal(pageAfterRelease(-810 - 30, 5, -30, -900, 400), 3)
})

test('the page in view is the one the strip is nearest, so the title turns at halfway', () => {
  assert.equal(pageAtOffset(0, 3, 400), 0)
  assert.equal(pageAtOffset(-199, 3, 400), 0)
  assert.equal(pageAtOffset(-201, 3, 400), 1)
  assert.equal(pageAtOffset(-4000, 3, 400), 2)
  assert.equal(pageAtOffset(80, 3, 400), 0)
})

test('an image fits whole in its room, tall or wide, and fills it until its size is known', () => {
  const rest = { width: 400, height: 600 }
  assert.deepEqual(fitBox(rest, { width: 1000, height: 3000 }), { width: 200, height: 600 })
  assert.deepEqual(fitBox(rest, { width: 2000, height: 500 }), { width: 400, height: 100 })
  assert.deepEqual(fitBox(rest, null), rest)
  assert.deepEqual(fitBox(rest, { width: 0, height: 0 }), rest)
})
