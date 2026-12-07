import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  backdropOpacity,
  clampScale,
  detailScale,
  dismisses,
  doubleTapScale,
  galleryOrder,
  imageExtension,
  imageSource,
  maxScale,
  panLimit,
  restBox,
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

test('a pinch stops at fit and at the closest zoom instead of going past them', () => {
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
