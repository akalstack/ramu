import { test } from 'node:test'
import assert from 'node:assert/strict'
import { composerInsetHeight, feedEndGap, feedEndInset, pillRowHeight } from '../src/runtime/feedEnd.ts'

test('the pill row takes its height and the gap above the box only while a pill shows', () => {
  assert.equal(pillRowHeight(44, 8, true), 52)
  assert.equal(pillRowHeight(44, 8, false), 0)
})

test('the end inset follows the box and includes the pill row, so the last line clears the pill', () => {
  assert.equal(feedEndInset({ composerHeight: 120, pillRow: 0, endGap: 8 }), 128)
  assert.equal(feedEndInset({ composerHeight: 120, pillRow: 52, endGap: 8 }), 180)
  assert.equal(feedEndInset({ composerHeight: 70, pillRow: 52, endGap: 8 }), 130)
})

test('folding the resting composer while scrolled up keeps the expanded composer height reserved for the bottom', () => {
  // Full composer is 148pt, collapsing toolbar is 44pt -> compact bar is 104pt.
  assert.equal(composerInsetHeight({ measured: 148, phase: 'shown', collapsedBy: 44, expanded: 148 }), 148)
  // Mid-collapse and fully hidden keep the expanded 148pt so scrolling back down never hits a short scroll range.
  assert.equal(composerInsetHeight({ measured: 126, phase: 'collapsing', collapsedBy: 44, expanded: 148 }), 148)
  assert.equal(composerInsetHeight({ measured: 104, phase: 'hidden', collapsedBy: 44, expanded: 148 }), 148)
  // Mid-expand stays flat at 148pt without jitter or momentum interruption.
  assert.equal(composerInsetHeight({ measured: 122, phase: 'expanding', collapsedBy: 44, expanded: 148 }), 148)
  // Real height changes while folded (chips/headers appearing or disappearing) are tracked accurately.
  assert.equal(composerInsetHeight({ measured: 134, phase: 'hidden', collapsedBy: 44, expanded: 148 }), 178)
  assert.equal(composerInsetHeight({ measured: 74, phase: 'hidden', collapsedBy: 44, expanded: 148 }), 118)
  // Growing above the previous expanded height (e.g. multiline draft) takes effect immediately.
  assert.equal(composerInsetHeight({ measured: 190, phase: 'expanding', collapsedBy: 44, expanded: 148 }), 190)
  assert.equal(composerInsetHeight({ measured: 190, phase: 'shown', collapsedBy: 44, expanded: 148 }), 190)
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
