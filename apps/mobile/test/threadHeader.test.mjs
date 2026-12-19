import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  NATIVE_BAR_HEIGHT,
  NATIVE_THREAD_HEADER,
  nativeThreadHeader,
  threadHeaderInset,
} from '../src/runtime/threadHeader.ts'

test('only iOS draws the thread bar natively, and one switch turns it off', () => {
  assert.equal(NATIVE_THREAD_HEADER, true)
  assert.equal(nativeThreadHeader('ios'), true)
  assert.equal(nativeThreadHeader('android'), false)
  assert.equal(nativeThreadHeader('web'), false)
  assert.equal(nativeThreadHeader('ios', false), false)
})

test('the transcript starts exactly below the status bar and the native bar, or at the floating header inset', () => {
  assert.equal(threadHeaderInset({ native: true, safeTop: 59, floatingInset: 111 }), 59 + NATIVE_BAR_HEIGHT)
  assert.equal(threadHeaderInset({ native: true, safeTop: 0, floatingInset: 52 }), NATIVE_BAR_HEIGHT)
  assert.equal(threadHeaderInset({ native: true, safeTop: -3, floatingInset: 52 }), NATIVE_BAR_HEIGHT)
  assert.equal(threadHeaderInset({ native: false, safeTop: 59, floatingInset: 111 }), 111)
})

test('the thread screen hands its bar to the native header and keeps the title fade under it', () => {
  const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
  assert.match(screen, /floating=\{!nativeBar\}/)
  assert.match(screen, /underlap=\{nativeBar\}/)
  assert.match(screen, /<TopFade visible=\{scrolled\}/)
})

test('the native thread bar centers its two-line title between Back and the trailing buttons', () => {
  const screen = readFileSync(new URL('../src/app/chat/[id]/index.tsx', import.meta.url), 'utf8')
  assert.match(screen, /align=\{nativeBar \? 'center' : 'left'\}/)
  const header = readFileSync(new URL('../src/components/Screen.tsx', import.meta.url), 'utf8')
  assert.match(header, /const barOver = !!large \|\| scrollEdge \|\| underlap/)
  assert.match(header, /headerTransparent: barOver/)
  assert.match(header, /maxWidth: centeredWidth/)
})
