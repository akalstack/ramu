import { test } from 'node:test'
import assert from 'node:assert/strict'

/** Made up for these tests. */
const BLOOD = `/// Adds up an order.
pub fn total(items: Items, rate: f64) -> f64 {
  let mut sum = 0.5
  for item in items { sum += item.price }
  // Rounded later.
  return if sum == 0x10 { fail("none $sum") } else { true }
}
`

// The file editor colours text inside the field only when the tokens spell out the exact text; otherwise the cursor jumps.
test('highlighted tokens spell out the exact source, entities and tabs included', async () => {
  const { grammarFor, highlightLines } = await import('../src/runtime/highlight.ts')
  const samples = [
    ['a.ts', `const x = a < b && c > d ? "q'" : '&amp;'\n// note <tag>\n\tif (x) {\n  return \`\${y}\`\n}\n`],
    ['a.py', 'def f(a, b):\n    return a <= b  # x & y\n'],
    ['a.blood', BLOOD],
    ['a.zig', 'const a: u8 = 1; // one\nconst b =\n    \\\\line "x"\n;\n'],
    ['a.gleam', 'pub fn main() -> Nil {\n  io.println("hi") // x\n}\n'],
    ['a.mojo', 'fn main() raises:\n    """Doc\n    more"""\n    var x: Int = 0x1F # y\n'],
    ['a.mbt', 'fn main {\n  let s =\n    #|text "x"\n  println(s)\n}\n'],
    ['a.odin', 'main :: proc() { x := 1 } // y\n'],
    ['a.html', '<div class="a">&nbsp;&lt;</div>\n'],
  ]
  for (const [path, source] of samples) {
    const lines = highlightLines(source, grammarFor(source, path))
    assert.ok(lines, path)
    assert.equal(lines.map((tokens) => tokens.map((token) => token.text).join('')).join('\n'), source, path)
  }
})

test('Blood is coloured by a fence and a file name, each part as what it is', async () => {
  const { grammarFor, highlightLines } = await import('../src/runtime/highlight.ts')
  assert.equal(grammarFor(BLOOD, 'blood'), 'blood')
  assert.equal(grammarFor(BLOOD, 'src/order.blood'), 'blood')
  const tokens = highlightLines(BLOOD, 'blood').flat()
  const scope = (text) => tokens.find((token) => token.text.trim() === text)?.scope
  assert.match(scope('/// Adds up an order.'), /comment/)
  assert.match(scope('pub'), /keyword/)
  assert.match(scope('f64'), /type/)
  assert.match(scope('0.5'), /number/)
  assert.match(scope('true'), /literal/)
  assert.match(scope('"none $sum"'), /string/)
  assert.match(scope('Items'), /type/)
})

test('every small grammar belongs to a language of the shared list', async () => {
  const { SMALL_GRAMMARS } = await import('../src/runtime/smallGrammars.ts')
  const { ADDED_LANGUAGES } = await import('@ramu/shared/workspace/codeLanguage')
  const { highlightLines } = await import('../src/runtime/highlight.ts')
  for (const id of Object.keys(SMALL_GRAMMARS)) {
    assert.ok(ADDED_LANGUAGES.some((language) => language.id === id), id)
    assert.ok(highlightLines('x', id), id)
  }
})
