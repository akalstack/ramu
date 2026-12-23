import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

// A thread opened while its agent writes: what is already there must be drawn settled. The native Markdown view fades in
// everything it is mounted with while its animation is on, so these follow when that animation is on.

/** `settling.ts` with just enough of React to mount it once and draw it again. */
function mount(behind = { value: false }) {
  let cursor = 0
  const slots = []
  const effects = []
  let frames = []
  const module = { exports: {} }
  const source = readFileSync(new URL('../src/components/settling.ts', import.meta.url), 'utf8')
  runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      requestAnimationFrame: (run) => frames.push(run),
      cancelAnimationFrame: () => (frames = []),
      require: () => ({
        createContext: () => behind,
        useContext: (context) => context.value,
        useState: (initial) => {
          const at = cursor++
          if (at === slots.length) slots.push(typeof initial === 'function' ? initial() : initial)
          return [slots[at], (next) => (slots[at] = next)]
        },
        useEffect: (run, deps) => {
          const at = cursor++
          if (slots[at]?.deps.every((dep, index) => dep === deps[index])) return
          effects.push(() => {
            slots[at]?.cleanup?.()
            slots[at] = { deps, cleanup: run() }
          })
        },
      }),
    },
  )
  const draw = (hook) => {
    cursor = 0
    hook(module.exports)
    // A state set while drawing draws again, as React does.
    cursor = 0
    const result = hook(module.exports)
    effects.splice(0).forEach((effect) => effect())
    return result
  }
  return { draw, frame: () => frames.splice(0).forEach((run) => run()) }
}

test('opening mid-reply shows what is written without the fade, then reveals what comes next', () => {
  const view = mount()
  const reveal = (text) => view.draw((m) => m.useReveal(text, true, false))
  assert.equal(reveal('Already written.'), false)
  assert.equal(reveal('Already written.'), false)
  assert.equal(reveal('Already written. And more'), true)
})

test('a reply that starts in front of the reader reveals from its first word', () => {
  const view = mount()
  assert.equal(
    view.draw((m) => m.useReveal('The', true, true)),
    true,
  )
})

test('what was written while away or reconnecting is put in without the fade', () => {
  const settling = { value: false }
  const view = mount(settling)
  const reveal = (text) => view.draw((m) => m.useReveal(text, true, false))
  reveal('One.')
  assert.equal(reveal('One. Two.'), true)
  settling.value = true
  assert.equal(reveal('One. Two. Three, written while away.'), false)
  settling.value = false
  assert.equal(reveal('One. Two. Three, written while away.'), false)
  assert.equal(reveal('One. Two. Three, written while away. Four'), true)
})

test('a thread settles when first drawn and again after it fell behind, for the frames that draw its rows', () => {
  const view = mount()
  const settling = (behind) => view.draw((m) => m.useSettling(behind))
  const twoFrames = () => {
    view.frame()
    view.frame()
  }
  assert.equal(settling(false), true)
  twoFrames()
  assert.equal(settling(false), false)
  assert.equal(settling(true), true)
  assert.equal(settling(false), true)
  twoFrames()
  assert.equal(settling(false), false)
})
