import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { feedEndGap, feedEndInset, pillRowHeight } from '../src/runtime/feedEnd.ts'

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
  assert.match(screen, /setAway\(gap > AWAY_GAP\)/)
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
