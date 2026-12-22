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
      URL,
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

test('the message box shows a quote as its words in the line, and a finished reference as one unit', () => {
  const shown = shownDraft(draft)
  assert.equal(shown.text, '“The passage in full” About @src/a.ts now')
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
  assert.deepEqual(plain(editShown(shown, shown.text.replace('” ', '”'))), { draft: 'About @src/a.ts now', caret: 0 })
  assert.deepEqual(plain(editShown(shown, shown.text.replace('a.ts', 'a.t'))), {
    draft: '> The passage\n> in full\n\nAbout now',
    caret: 28,
  })
  // The space after a reference is what keeps it one: a backspace there takes the reference with it.
  assert.deepEqual(plain(editShown(shown, shown.text.replace('ts now', 'tsnow'))), {
    draft: '> The passage\n> in full\n\nAbout now',
    caret: 28,
  })
  assert.deepEqual(plain(editShown(shown, shown.text.replace('About', 'Abut'))), {
    draft: '> The passage\n> in full\n\nAbut @src/a.ts now',
  })
})

test('every kind of reference a picker inserts is taken whole by the next backspace', () => {
  for (const [kind, inserted] of [
    ['file', '@a.ts '],
    ['file', '@"repo/my file.ts" '],
    ['skill', '$review '],
    ['model', '@opus-5.5 '],
    ['command', '/goal '],
    ['command', '/clear'],
  ]) {
    const shown = shownDraft(inserted)
    assert.deepEqual(plain(shown.atoms.map((atom) => atom.kind)), [kind])
    assert.deepEqual(plain(editShown(shown, inserted.slice(0, -1))), { draft: '', caret: 0 })
  }
})

test('a selection over part of a reference takes it whole, and typing beside one stays apart from it', () => {
  const shown = shownDraft('Ask $review now')
  assert.deepEqual(plain(editShown(shown, 'Ask iew now')), { draft: 'Ask now', caret: 4 })
  assert.deepEqual(plain(editShown(shown, 'Ask $reviewx now')), { draft: 'Ask $review x now', caret: 13 })
  assert.deepEqual(plain(editShown(shown, 'Ask x$review now')), { draft: 'Ask x $review now', caret: 5 })
  // A name at the very end is still being written.
  assert.deepEqual(plain(editShown(shownDraft('/goal'), '/goals')), { draft: '/goals' })
})

test('a quote sits in the line with one space after it, whether or not a space was typed, and never adds a line', () => {
  const { withQuote } = real(new URL('../../../packages/shared/src/chat/asideDraft.ts', import.meta.url))
  const quoted = withQuote('', 'The passage')
  const shown = shownDraft(quoted)
  assert.equal(shown.text, '“The passage” ')
  assert.ok(!shown.text.includes('\n'))
  // Typing after it sits beside it; a space typed first is the same one space.
  assert.deepEqual(plain(editShown(shown, `${shown.text}ok`)), { draft: `${quoted}ok` })
  assert.equal(shownDraft(`${quoted} ok`).text, '“The passage” ok')
  assert.equal(shownDraft(withQuote('Look', 'The passage')).text, 'Look\n\n“The passage” ')
  // One backspace after it takes the quote and its space.
  assert.deepEqual(plain(editShown(shownDraft(`${quoted} ok`), '“The passage”ok')), { draft: 'ok', caret: 0 })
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
    draft: 'Deploy with now',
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

test('a thread or pull request shows as its title, stands for its whole link and is taken away whole', () => {
  const thread = '[Fix login](ramu-thread:task-1)'
  const pull = '[#12 Add login](https://github.com/acme/app/pull/12)'
  const draft = `See ${thread} and ${pull} now`
  const shown = shownDraft(draft)
  assert.equal(shown.text, 'See Fix login and #12 Add login now')
  assert.deepEqual(plain(shown.atoms.map(({ kind, label, target }) => ({ kind, label, target }))), [
    { kind: 'thread', label: 'Fix login', target: 'task-1' },
    { kind: 'pull-request', label: '#12 Add login', target: 'https://github.com/acme/app/pull/12' },
  ])
  assert.deepEqual(plain(editShown(shown, `${shown.text}!`)), { draft: `${draft}!` })
  // One backspace after the space behind it takes the whole link and that space.
  assert.deepEqual(plain(editShown(shown, shown.text.replace('login and', 'loginand'))), {
    draft: `See and ${pull} now`,
    caret: 4,
  })
})

test('Copy link pasted into the message box becomes the thread chip, with the caret after its title', () => {
  const shown = shownDraft('Look at ')
  const pasted = '[Fix login](ramu-thread:task-1)'
  const next = editShown(shown, `Look at ${pasted}`)
  assert.deepEqual(plain(next), { draft: `Look at ${pasted}`, caret: 'Look at Fix login'.length })
  // A word typed right after it stays apart from it.
  assert.deepEqual(plain(editShown(shownDraft(next.draft), 'Look at Fix loginx')), {
    draft: `Look at ${pasted} x`,
    caret: 'Look at Fix login x'.length,
  })
})

test('several links and a bare thread link paste as chips, with the caret after the title shown', () => {
  const first = '[Fix login](ramu-thread:task-1)'
  const second = '[Add tests](ramu-thread:task-2)'
  const both = editShown(shownDraft('Compare  now'), `Compare ${first} and ${second} now`)
  assert.deepEqual(plain(shownDraft(both.draft).atoms.map((atom) => atom.target)), ['task-1', 'task-2'])
  assert.equal(shownDraft(both.draft).text, 'Compare Fix login and Add tests now')
  // Right after another chip, a space keeps them apart and the caret still follows the title.
  assert.deepEqual(plain(editShown(shownDraft(first), `Fix login${second}`)), {
    draft: `${first} ${second}`,
    caret: 'Fix login Add tests'.length,
  })
  const threads = [{ id: 'task-1', title: 'Fix login' }]
  assert.deepEqual(plain(editShown(shownDraft('See  now'), 'See ramu-thread:task-1 now', threads)), {
    draft: `See ${first} now`,
    caret: 'See Fix login'.length,
  })
  assert.deepEqual(plain(editShown(shownDraft(''), 'ramu-thread:task-9', threads)), { draft: 'ramu-thread:task-9' })
})
