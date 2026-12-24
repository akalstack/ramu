import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  feedEndGap,
  feedEndInset,
  glidesToEnd,
  LATEST_PILL,
  latestPill,
  pillRowHeight,
} from '../src/runtime/feedEnd.ts'

test('the pill row takes its height and the gap above the box only while a pill shows', () => {
  assert.equal(pillRowHeight(44, 8, true), 52)
  assert.equal(pillRowHeight(44, 8, false), 0)
})

test('the end inset follows real composer height changes (multiline, chips, trays) and includes the pill row', () => {
  assert.equal(feedEndInset({ composerHeight: 120, pillRow: 0, endGap: 8 }), 128)
  assert.equal(feedEndInset({ composerHeight: 120, pillRow: 52, endGap: 8 }), 180)
  // Real height changes (e.g. multiline draft or tray appearing/clearing) move the end inset directly.
  assert.equal(feedEndInset({ composerHeight: 190, pillRow: 0, endGap: 8 }), 198)
  assert.equal(feedEndInset({ composerHeight: 96, pillRow: 52, endGap: 8 }), 156)
})

test('scrolling away from the end keeps the composer expanded and its height unchanged', () => {
  const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
  const composer = readFileSync(new URL('../src/components/Composer.tsx', import.meta.url), 'utf8')
  // Scrolling away toggles Scroll to latest, never a resting/compact fold on Composer.
  assert.match(screen, /pillEvent\(\{ type: 'scroll', gap \}\)/)
  assert.doesNotMatch(screen, /\bresting=|\bonRestPhase=|\bonRestHeight=/)
  assert.doesNotMatch(composer, /\bCollapsing\b|\bresting\??:/)
  // Real height changes (onComposerLayout, clearing a multiline draft on send) still update endInset.
  assert.match(screen, /onClearing=\{onComposerClearing\}/)
  assert.match(screen, /onLayout=\{\(e\) => onComposerLayout\(e\.nativeEvent\.layout\.height\)\}/)
})

test('distance from the transcript end accounts for native insets on iOS/Android and web end spacers', () => {
  // iOS reports contentInset.bottom on scroll events.
  assert.equal(
    feedEndGap({
      os: 'ios',
      contentHeight: 3000,
      viewportHeight: 800,
      scrollOffset: 2398,
      contentInsetBottom: 198,
      endInset: 198,
      keyboardInset: 0,
    }),
    0,
  )
  // Android omits synthetic inset from scroll events, so endInset + keyboardInset supply it.
  assert.equal(
    feedEndGap({
      os: 'android',
      contentHeight: 3000,
      viewportHeight: 800,
      scrollOffset: 2398,
      contentInsetBottom: undefined,
      endInset: 198,
      keyboardInset: 0,
    }),
    0,
  )
  assert.equal(
    feedEndGap({
      os: 'android',
      contentHeight: 3000,
      viewportHeight: 800,
      scrollOffset: 2500,
      contentInsetBottom: undefined,
      endInset: 198,
      keyboardInset: 310,
    }),
    208,
  )
  // Web renders the end spacer inside contentHeight itself, so no extra inset is added.
  assert.equal(
    feedEndGap({
      os: 'web',
      contentHeight: 3198,
      viewportHeight: 800,
      scrollOffset: 2398,
      contentInsetBottom: undefined,
      endInset: 198,
      keyboardInset: 0,
    }),
    0,
  )
})

/** Feeds events through the pill, listing every time it appeared or left. */
function play(events, state = LATEST_PILL) {
  const changes = []
  for (const event of events) {
    const next = latestPill(state, event)
    if (next.away !== state.away) changes.push(next.away ? 'show' : 'hide')
    state = next
  }
  return { state, changes }
}
const scroll = (gap) => ({ type: 'scroll', gap })
const away = play([scroll(2000)]).state

test('one tap hides Scroll to latest once, whatever the list reports on its way to the end', () => {
  // The glide, then rows measured and text written on the way pushing the end further, then arrival.
  const events = [{ type: 'tap' }, ...[1900, 1200, 600, 40, 300, 900, 120, 0, 200, 0].map(scroll)]
  assert.deepEqual(play(events, away).changes, ['hide'])
})

test('a tap on the leaving pill changes nothing', () => {
  const leaving = latestPill(away, { type: 'tap' })
  assert.equal(latestPill(leaving, { type: 'tap' }), leaving)
})

test('scrolling up during the exit brings it back, once', () => {
  const events = [{ type: 'tap' }, scroll(900), { type: 'move' }, scroll(30), scroll(300), scroll(500)]
  assert.deepEqual(play(events, away).changes, ['hide', 'show'])
})

test('a send keeps it hidden while the sent row lands, until the reader moves', () => {
  assert.deepEqual(play([{ type: 'send' }, scroll(400), scroll(0)]).changes, [])
  assert.deepEqual(play([{ type: 'send' }, { type: 'move' }, scroll(400)]).changes, ['show'])
})

test('a short way to the end glides; a long one, or Reduce Motion, goes at once', () => {
  assert.equal(glidesToEnd(900, 700, false), true)
  assert.equal(glidesToEnd(9000, 700, false), false)
  assert.equal(glidesToEnd(900, 700, true), false)
})
