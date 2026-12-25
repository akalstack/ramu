import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'

const source = join(import.meta.dirname, '../src')

/** Rounded pressed fills whose words or marks would touch their edge: no room at the sides and no size of their own. */
function tightFills(file, text) {
  const found = []
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const keys = new Map(
        node.properties.filter((p) => p.name).map((p) => [p.name.getText(), p.initializer?.getText() ?? '']),
      )
      const roomy =
        ['padding', 'paddingHorizontal', 'width', 'minWidth'].some((key) => keys.has(key)) ||
        (keys.has('paddingLeft') && keys.has('paddingRight'))
      if (keys.get('backgroundColor')?.includes('c.pressed') && keys.has('borderRadius') && !roomy)
        found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return found
}

test('a rounded pressed fill leaves room beside what it holds', () => {
  const files = readdirSync(source, { recursive: true }).filter((file) => file.endsWith('.tsx'))
  const found = files.flatMap((file) =>
    tightFills(relative(source, join(source, file)), readFileSync(join(source, file), 'utf8')),
  )
  // On a transcript's page, spread ROW_FILL; in a card or list, pad the row.
  assert.deepEqual(found, [])
})

test('the check catches a row whose words touch its fill', () => {
  const row = (room) =>
    `const s = ({ pressed }) => ({ borderRadius: 8, ${room}backgroundColor: pressed ? c.pressed : undefined })`
  assert.equal(tightFills('row.tsx', row('')).length, 1)
  assert.equal(tightFills('row.tsx', row('paddingRight: 8, ')).length, 1)
  assert.equal(tightFills('row.tsx', row('paddingHorizontal: 8, ')).length, 0)
})
