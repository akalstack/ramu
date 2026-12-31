import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { frameSoundScript } from '../src/runtime/frameSound.ts'

/** A page with the parts of the browser the script meets. */
function openPage(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  class HTMLMediaElement extends EventTarget {
    paused = true
    ended = false
    muted = false
    volume = 1
    play() {
      this.paused = this.ended = false
      return Promise.resolve()
    }
    pause() {
      this.paused = true
      this.dispatchEvent(new Event('pause'))
    }
    finish() {
      this.paused = this.ended = true
      this.dispatchEvent(new Event('ended'))
    }
  }
  class AudioScheduledSourceNode {
    constructor(context) {
      this.context = context
    }
    start() {
      this.started = true
    }
  }
  const window = new EventTarget()
  const document = new EventTarget()
  const said = []
  Object.assign(window, {
    HTMLMediaElement,
    AudioScheduledSourceNode,
    ReactNativeWebView: { postMessage: (data) => said.push(JSON.parse(data)) },
  })
  runInNewContext(frameSoundScript('one'), {
    window,
    document,
    HTMLMediaElement,
    addEventListener: window.addEventListener.bind(window),
    setTimeout,
    clearTimeout,
  })
  const quiet = (value, instance = 'one') =>
    window.dispatchEvent(new MessageEvent('message', { data: { ramuInteractive: 1, instance, type: 'quiet', value } }))
  return { HTMLMediaElement, AudioScheduledSourceNode, said: () => said.splice(0).map((m) => m.value), quiet }
}

test('a list played through one Audio is one sound, gaps between its clips included', (t) => {
  const page = openPage(t)
  const audio = new page.HTMLMediaElement()
  audio.play()
  assert.deepEqual(page.said(), [true])
  audio.finish()
  t.mock.timers.tick(1000)
  audio.play()
  t.mock.timers.tick(10_000)
  assert.deepEqual(page.said(), [], 'the gap is not an end')
  audio.finish()
  t.mock.timers.tick(3000)
  assert.deepEqual(page.said(), [false])
})

test('a muted video is not a sound', (t) => {
  const page = openPage(t)
  const video = new page.HTMLMediaElement()
  video.muted = true
  video.play()
  assert.deepEqual(page.said(), [])
})

test('quiet stops what plays and keeps a list from going on, until the page is in front again', (t) => {
  const page = openPage(t)
  const audio = new page.HTMLMediaElement()
  audio.play()
  page.quiet(true, 'another page')
  assert.equal(audio.paused, false)
  page.quiet(true)
  assert.equal(audio.paused, true)
  audio.play()
  assert.equal(audio.paused, true, 'the next clip waits')
  page.quiet(false)
  assert.equal(audio.paused, true, 'nothing starts by itself')
  audio.play()
  assert.equal(audio.paused, false)
})

test('Web Audio is held while quiet and goes on afterwards', (t) => {
  const page = openPage(t)
  const context = {
    state: 'running',
    suspend: async () => void (context.state = 'suspended'),
    resume: async () => void (context.state = 'running'),
  }
  const node = new page.AudioScheduledSourceNode(context)
  node.start()
  assert.equal(node.started, true)
  page.quiet(true)
  assert.equal(context.state, 'suspended')
  page.quiet(false)
  assert.equal(context.state, 'running')
})
