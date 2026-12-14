import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const src = new URL('../src/', import.meta.url)

function run(url, require) {
  const code = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const module = { exports: {} }
  runInNewContext(code, { exports: module.exports, module, require })
  return module.exports
}

const scale = () => {
  const tokens = run(new URL('../../../packages/shared/src/tokens.ts', src))
  return run(new URL('theme/scale.ts', src), () => tokens)
}

test('an icon button never draws its icon smaller than the compact icon, and always has a 44pt target', () => {
  const { iconButtonGlyph, slopFor, control, TOUCH_TARGET } = scale()
  for (let box = 12; box <= 56; box++) {
    assert.ok(iconButtonGlyph(box) >= control.icon.sm, `${box}pt button`)
    assert.ok(box + slopFor(box) * 2 >= TOUCH_TARGET, `${box}pt button`)
  }
})

/** The opening tag of every element of these names, braces and all. */
function tags(file, names) {
  const source = ts.createSourceFile(file, readFileSync(new URL(file, src), 'utf8'), ts.ScriptTarget.Latest, true)
  const found = []
  const visit = (node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && names.includes(node.tagName.getText()))
      found.push({
        line: source.getLineAndCharacterOfPosition(node.pos).line + 1,
        attributes: Object.fromEntries(
          node.attributes.properties
            .filter(ts.isJsxAttribute)
            .map((attribute) => [attribute.name.getText(), attribute.initializer?.getText() ?? '']),
        ),
      })
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { found, text: source.text }
}

test('a button drawn smaller than 44pt reaches it with slopFor or enough hit slop', () => {
  const short = []
  for (const file of readdirSync(src, { recursive: true }).filter((name) => name.endsWith('.tsx'))) {
    const { found, text } = tags(file, ['Pressable', 'NativePressable', 'GesturePressable'])
    const named = (value) =>
      /^\d+$/.test(value) ? Number(value) : Number(text.match(new RegExp(`^const ${value} = (\\d+)$`, 'm'))?.[1])
    for (const { line, attributes } of found) {
      // Only boxes of a fixed size can be read from the source; one that grows with its content is not judged here.
      const [width, height] = ['width', 'height'].map((side) =>
        named(attributes.style?.match(new RegExp(`[{ ]${side}: (\\w+)[, \\n]`))?.[1] ?? 'none'),
      )
      const box = Math.min(width, height)
      if (!(box < 44)) continue
      const slop = attributes.hitSlop?.replace(/[{}]/g, '') ?? ''
      if (slop.includes('slopFor') || Number(slop) * 2 + box >= 44 || slop.includes('(44 - CLOSE) / 2')) continue
      short.push(`${file}:${line}`)
    }
  }
  assert.deepEqual(short, [])
})
