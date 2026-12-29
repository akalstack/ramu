import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  fadesWithoutTimeline,
  foldedTimelines,
  hasAskedOfAnything,
  hasReachingWide,
  replacedKeyframes,
} from './check-built-styles.mjs'

test('finds a timeline folded into the animation shorthand', () => {
  const folded = '.a{animation:1ms ease-in-out t scroll(self y),1ms b scroll(self y);animation-fill-mode:both}'
  assert.equal(foldedTimelines(folded).length, 1)
  assert.equal(foldedTimelines('.a{color:red;animation:1ms t view()}').length, 1)
  assert.equal(foldedTimelines('.a{animation:1ms t --cards}').length, 1)
})

test('leaves alone a separate timeline, ordinary animations and their variables', () => {
  assert.deepEqual(foldedTimelines('.a{animation:1ms t;animation-timeline:scroll(self y)}'), [])
  assert.deepEqual(foldedTimelines('.a{animation:arrive var(--enter,180ms) var(--ease) both}'), [])
  assert.deepEqual(foldedTimelines('.scroll-fade{--animation:scroll(self y)}'), [])
})

test('names a fade whose rule lost its timeline, wherever in the file it stands', () => {
  const css =
    '.fade-y{mask:none}@supports (animation-timeline:scroll()){.fade-y{animation:1ms t;animation-timeline:scroll(self y)}}.fade-x{animation:1ms t}'
  assert.deepEqual(fadesWithoutTimeline(css, ['fade-y', 'fade-x']), ['fade-x'])
})

test('names keyframes the package has put its own version back over', () => {
  const own = '@keyframes f{0%{--t:0px}.012%,to{--t:12px}}'
  const theirs = '@keyframes f{0%{--t:0px}to{--t:12px}}'
  assert.deepEqual(replacedKeyframes(theirs + own, ['f']), [])
  assert.deepEqual(replacedKeyframes(own + theirs, ['f', 'gone']), ['f', 'gone'])
})

test('finds rules that reach past :has() to a part without a class of its own', () => {
  const wide = (css) => hasReachingWide(css).length
  assert.equal(wide('.row:has(:focus-visible)>button{opacity:1}'), 1)
  assert.equal(wide('[data-slot=toast]:not(:has([data-slot=a],[role=b])) [data-slot=c]{margin:0}'), 1)
  assert.equal(wide(String.raw`.menu .\[\&\:has\(\.a\)_\>_svg\]\:mt-1:has(.a)>svg,.other{margin:0}`), 1)
  assert.equal(
    wide(String.raw`:is(:where(.group\/head):has(:focus-visible) .x\:\[\&\>button\]) > button{opacity:1}`),
    1,
  )
  assert.equal(wide('.row:has(:focus-visible){color:red}.row:has(>svg) .icon,.row:hover svg{color:red}'), 0)
  assert.equal(wide('@media (hover:hover){.turn>:has(~:not(:empty)) .message-actions{opacity:1}}'), 0)
})

test('finds rules that ask :has() of an element they have not named', () => {
  const asked = (css) => hasAskedOfAnything(css).length
  assert.equal(asked('.turn>:has(~:not(:empty)) .message-actions{margin:0}'), 1)
  assert.equal(asked('.turn>:not(:has(~:not(:empty))) .message-actions{margin:0}'), 1)
  assert.equal(asked(':where(div):has(>[data-slot=popover-content]){z-index:1}'), 1)
  assert.equal(asked(':is(.turn>*):not(:has(~:not(:empty))) .message-actions{margin:0}'), 0)
  assert.equal(asked('.row:not(:hover,:has(:focus-visible)) .rest,[data-open]:has(>svg){margin:0}'), 0)
  assert.equal(asked(String.raw`:is(:where(.group\/head):has(:focus-visible) .x){opacity:1}`), 0)
})
