import assert from 'node:assert/strict'
import { test } from 'node:test'
import { earlyUses, importCycles } from './check-bundle-order.mjs'

const names = (code) => earlyUses(code).map((use) => use.name)

test('finds a value built from a later module, directly or through a call', () => {
  assert.deepEqual(names('var query = `{ ${fields} }`;\nvar fields = "id";'), ['fields'])
  assert.deepEqual(names('function build() { return { fields } }\nvar query = build();\nvar fields = "id";'), [
    'fields',
  ])
  assert.deepEqual(names('class Reader { constructor() { this.n = limit } }\nnew Reader();\nvar limit = 1;'), ['limit'])
  assert.deepEqual(names('var all = [...kinds];\nvar kinds = [];'), ['kinds'])
})

test('leaves alone code that runs later or names something else', () => {
  assert.deepEqual(names('var read = () => fields;\nfunction other() { return fields }\nvar fields = "id";'), [])
  assert.deepEqual(names('var a = ((fields) => fields)("x");\nvar b = { fields: a.fields };\nvar fields = "id";'), [])
  assert.deepEqual(names('var fields = "id";\nvar query = `{ ${fields} }`;'), [])
})

test('finds bundle files that import each other, not ones loaded on demand', () => {
  const cycle = new Map([
    ['/out/a.js', 'import "./b.js";'],
    ['/out/b.js', 'export * from "./a.js";'],
  ])
  assert.equal(importCycles(cycle).length, 1)
  cycle.set('/out/b.js', 'await import("./a.js");')
  assert.equal(importCycles(cycle).length, 0)
})
