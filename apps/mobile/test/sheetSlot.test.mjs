import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import ts from 'typescript'

// What a sheet shows while it slides away, drawn by React itself. The sheet here stands for the native one: it says
// whether it is up and draws its content.

const { window } = new JSDOM('<main></main>')
const { document } = window
Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true })
after(() => window.close())
const React = await import('react')
const { act, createElement: h, useState } = React
const { createRoot } = await import('react-dom/client')

const module = { exports: {} }
runInNewContext(
  ts.transpileModule(readFileSync(new URL('../src/components/SheetSlot.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText,
  { module, exports: module.exports, require: createRequire(import.meta.url), setTimeout, clearTimeout },
)
const { SheetSlot, useSheetContent, KEEP_CLOSED_SHEET_MS } = module.exports

function Sheet(given) {
  const { open, title, children } = useSheetContent(given)
  return h('section', { 'data-up': open }, h('h1', null, title), children)
}
/** A field that keeps what was typed for as long as React keeps it. */
function Field({ name }) {
  const [text] = useState(name)
  return h('p', null, text)
}
const mount = () => {
  const root = createRoot(document.querySelector('main'))
  return { draw: (element) => act(async () => root.render(element)), end: () => act(async () => root.unmount()) }
}
const text = () => document.querySelector('section')?.textContent ?? null
const up = () => document.querySelector('section')?.dataset.up ?? null

test('a sheet about a picked item keeps its content while it leaves', async () => {
  const { draw, end } = mount()
  const sheet = (picked) =>
    h(Sheet, { open: !!picked, title: picked?.name, onClose() {} }, picked ? h(Field, { name: picked.name }) : null)
  await draw(sheet({ name: 'First' }))
  await draw(sheet(null))
  assert.equal(up(), 'false')
  assert.equal(text(), 'FirstFirst')
  await draw(sheet({ name: 'Second' }))
  assert.equal(up(), 'true')
  assert.equal(text(), 'SecondSecond', 'nothing typed for the first item is left in the second')
  await end()
})

test('a sheet its screen stops drawing closes first, then goes', async () => {
  const { draw, end } = mount()
  const slot = (form) => h(SheetSlot, null, form ? h(Sheet, { open: true, title: form, onClose() {} }, 'Form') : null)
  await draw(slot(null))
  assert.equal(text(), null)
  await draw(slot('Rename'))
  assert.equal(up(), 'true')
  await draw(slot(null))
  assert.equal(up(), 'false')
  assert.equal(text(), 'RenameForm')
  await draw(slot('Rename again'))
  assert.equal(up(), 'true')
  await draw(slot(null))
  await act(async () => new Promise((done) => setTimeout(done, KEEP_CLOSED_SHEET_MS + 50)))
  assert.equal(text(), null)
  await end()
})
