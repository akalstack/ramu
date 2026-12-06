import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

/** A module and what it imports, as they are; `given` stands in for the modules a test cannot run. */
function real(url, given = {}) {
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(url, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id) =>
        id in given
          ? given[id]
          : id.endsWith('.png')
            ? id
            : real(
                id.startsWith('@ramu/shared/')
                  ? new URL(`../../../packages/shared/src/${id.slice('@ramu/shared/'.length)}.ts`, import.meta.url)
                  : new URL(`${id}.ts`, url),
                given,
              ),
    },
  )
  return module.exports
}
const { shownDraft, editShown } = real(new URL('../src/runtime/inlineQuotes.ts', import.meta.url))
const { quoteLink } = real(new URL('../src/runtime/nativeMarkdownSource.ts', import.meta.url))
const plain = (value) => JSON.parse(JSON.stringify(value))

const draft = '> The passage\n> in full\n\nAbout @src/a.ts now'

test('the message box shows a quote as its words on a line of its own, and a finished reference as one unit', () => {
  const shown = shownDraft(draft)
  assert.equal(shown.text, '“The passage in full”\nAbout @src/a.ts now')
  assert.deepEqual(plain(shown.atoms.map(({ kind, start, end }) => ({ kind, start, end }))), [
    { kind: 'quote', start: 0, end: 22 },
    { kind: 'file', start: 28, end: 37 },
  ])
  // A file named inside a quote is part of the quote, not a reference of its own.
  assert.deepEqual(plain(shownDraft('> see @src/b.ts here\n\nok').atoms.map((atom) => atom.kind)), ['quote'])
})

test('typing keeps every quote whole in the draft, wherever it is typed', () => {
  const shown = shownDraft(draft)
  assert.deepEqual(plain(editShown(shown, `${shown.text}!`)), { draft: `${draft}!` })
  // Inside a quote's words, what is typed goes after the quote.
  assert.deepEqual(plain(editShown(shown, `“Thx${shown.text.slice(3)}`)), {
    draft: '> The passage\n> in full\n\nxAbout @src/a.ts now',
    caret: 23,
  })
  // In front of a quote, the quote keeps its own line.
  assert.deepEqual(plain(editShown(shown, `Hi${shown.text}`)), {
    draft: `Hi\n${draft}`,
    caret: 2,
  })
})

test('one backspace takes a whole quote or a whole reference, and other deletions only what they cover', () => {
  const shown = shownDraft(draft)
  assert.deepEqual(plain(editShown(shown, shown.text.replace('”\n', '”'))), { draft: 'About @src/a.ts now', caret: 0 })
  assert.deepEqual(plain(editShown(shown, shown.text.replace('a.ts', 'a.t'))), {
    draft: '> The passage\n> in full\n\nAbout  now',
    caret: 28,
  })
  // Deleting the space after a reference is an ordinary deletion; the reference can then be edited letter by letter.
  assert.deepEqual(plain(editShown(shown, shown.text.replace('ts now', 'tsnow'))), {
    draft: '> The passage\n> in full\n\nAbout @src/a.tsnow',
  })
})

test('a saved secret shows as its name, stands for its whole reference and is taken away whole', () => {
  const reference =
    '[secret "Vercel token" in `/data/secret-files/ab12`: read it inside the command that needs it, never print it]'
  const draft = `Deploy with ${reference} now`
  const shown = shownDraft(draft)
  assert.equal(shown.text, 'Deploy with 🔑 Vercel token now')
  assert.deepEqual(plain(shown.atoms.map(({ kind, label, target }) => ({ kind, label, target }))), [
    { kind: 'secret', label: 'Vercel token', target: '/data/secret-files/ab12' },
  ])
  // Typing after it keeps the reference whole in the draft.
  assert.deepEqual(plain(editShown(shown, `${shown.text}!`)), { draft: `${draft}!` })
  // One backspace at its end takes the whole reference.
  const end = shown.atoms[0].end
  assert.deepEqual(plain(editShown(shown, shown.text.slice(0, end - 1) + shown.text.slice(end))), {
    draft: 'Deploy with  now',
    caret: 12,
  })
  // Typing inside its name goes after it.
  assert.deepEqual(plain(editShown(shown, `${shown.text.slice(0, 16)}x${shown.text.slice(16)}`)), {
    draft: `Deploy with ${reference}x now`,
    caret: end + 1,
  })
})

test('a sent quote becomes one link on one line whose words name no file and break no Markdown', () => {
  assert.equal(
    quoteLink('Run `npm test` on [a] @src/a.ts\nfor $5 *now*', 2),
    "[Run 'npm test' on (a) \\@src/a.ts for \\$5 \\*now\\*](ramu-quote:2)",
  )
  const long = quoteLink('word '.repeat(40), 0)
  assert.ok(long.length < 90 && long.includes('…'))
})

test('the native view shows a file chip by its name, a folder with its own icon, and a skill by its name', () => {
  const { referencePills } = real(new URL('../src/components/NativeMarkdown.tsx', import.meta.url), {
    react: { createContext: () => ({}), useContext() {}, useMemo: (run) => run() },
    'react/jsx-runtime': { jsx() {}, jsxs() {} },
    'react-native': {
      Image: { resolveAssetSource: (id) => ({ uri: `asset:${id}` }) },
      Platform: { OS: 'ios' },
      StyleSheet: {},
      UIManager: { hasViewManagerConfig: () => true },
      View: 'View',
    },
    'react-native-enriched-markdown': {},
    '../runtime/feedback': {},
    '../i18n': {},
    '../theme': {},
  })
  assert.deepEqual(
    plain(
      referencePills(
        'Open [@src/app.ts:4](ramu-file:src%2Fapp.ts%3A4), [@apps/web/](ramu-file:apps%2Fweb%2F) and [$review](ramu-skill:review)',
        'accent',
      ),
    ),
    {
      'ramu-file:src%2Fapp.ts%3A4': { label: 'app.ts:4' },
      'ramu-file:apps%2Fweb%2F': {
        label: 'web',
        iconUri: 'asset:../../assets/chips/folder.png',
        iconTintColor: 'accent',
      },
      'ramu-skill:review': { label: 'review' },
    },
  ) // A link keeps its own words, as on the desktop.
  assert.deepEqual(plain(referencePills('See [the setup guide](ramu-file:docs%2Fsetup.md)', 'accent')), {
    'ramu-file:docs%2Fsetup.md': { label: 'the setup guide' },
  })
})
