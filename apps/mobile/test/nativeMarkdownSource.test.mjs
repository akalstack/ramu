import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('/packages/shared/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const {
  copiedMarkdown,
  holdPartial,
  markdownFileHrefs,
  nativeMarkdownSource,
  pullRequestChipLink,
  quoteLink,
  splitCodeFences,
} = await import('../src/runtime/nativeMarkdownSource.ts')

test('file and skill references become links the native view can open; code keeps them as written', () => {
  assert.equal(
    nativeMarkdownSource('Open @src/app.ts with $review'),
    'Open [@src/app.ts](ramu-file:src%2Fapp.ts) with [$review](ramu-skill:review)',
  )
  assert.equal(nativeMarkdownSource('Run `@src/app.ts` as is'), 'Run `@src/app.ts` as is')
})

test('a workspace image inside a paragraph opens from a chip, so the message stays one the person can select', () => {
  assert.equal(nativeMarkdownSource('See ![shot](screens/a.png) here'), 'See [shot](ramu-file:screens%2Fa.png) here')
  assert.equal(nativeMarkdownSource('Write `![shot](a.png)` for it'), 'Write `![shot](a.png)` for it')
  assert.equal(nativeMarkdownSource('![shot](https://example.com/a.png)'), '![shot](https://example.com/a.png)')
  // Alone on its line it is split out and drawn as its own image, so the native view keeps the rest.
  assert.equal(nativeMarkdownSource('Here:\n\n![shot](screens/a.png)'), 'Here:\n\n![shot](screens/a.png)')
})

test('a file named in backticks becomes a link, but not inside a code block', () => {
  assert.equal(nativeMarkdownSource('Edit `src/app.ts` now'), 'Edit [src/app.ts](ramu-file:src%2Fapp.ts) now')
  assert.equal(nativeMarkdownSource('Run `npm test`'), 'Run `npm test`')
  const fenced = '```\nsee `src/app.ts`\n```'
  assert.equal(nativeMarkdownSource(fenced), fenced)
})

test('a Markdown link to a file or folder becomes a chip with its own words, as on the desktop; a web link stays a link', () => {
  assert.equal(
    nativeMarkdownSource('One file per command in [apps/server/src/cli/](apps/server/src/cli/)'),
    'One file per command in [apps/server/src/cli/](ramu-file:apps%2Fserver%2Fsrc%2Fcli%2F)',
  )
  assert.equal(nativeMarkdownSource('Uses [prompts](https://x.dev/prompts)'), 'Uses [prompts](https://x.dev/prompts)')
  // A path the host says opens nothing keeps only its words.
  assert.equal(
    nativeMarkdownSource('See [the guide](docs/gone.md)', () => false),
    'See the guide',
  )
})

test('closed code fences come out of the text view, so a long line scrolls instead of wrapping', () => {
  assert.deepEqual(splitCodeFences('Run this:\n\n```ts\nconst a = 1\n```\n\nThen done.'), [
    { kind: 'text', source: 'Run this:\n' },
    { kind: 'code', source: 'const a = 1', lang: 'ts' },
    { kind: 'text', source: '\nThen done.' },
  ])
  assert.deepEqual(splitCodeFences('~~~\nplain\n~~~'), [{ kind: 'code', source: 'plain' }])
})

test('a line break written as <br> breaks the line, in a table cell too, and stays as written in code', () => {
  assert.equal(nativeMarkdownSource('| a<br>b | `<br>` |'), '| a&#10;b | `<br>` |')
  assert.equal(nativeMarkdownSource('```\na<br/>b\n```'), '```\na<br/>b\n```')
})

test('a fence still being written is already its own code block, the same one once it closes', () => {
  assert.deepEqual(splitCodeFences('Start\n```js\nlet a'), [
    { kind: 'text', source: 'Start' },
    { kind: 'code', source: 'let a', lang: 'js', open: true },
  ])
})

test('while a reply is written, a table waits for its divider and a fence for its first line', () => {
  assert.equal(holdPartial('Prices:\n\n| Name | Pri'), 'Prices:\n')
  assert.equal(holdPartial('Prices:\n\n| Name | Price |\n'), 'Prices:\n')
  assert.equal(holdPartial('Prices:\n\n| Name | Price |\n|:-:|--'), 'Prices:\n\n| Name | Price |\n| :-: | -- |')
  assert.equal(holdPartial('| Name | Price |\n|'), '| Name | Price |\n| --- | --- |')
  const table = '| Name | Price |\n|---|---|\n| Tea'
  assert.equal(holdPartial(table), table)
  // Lines that only look like a table show as soon as the next line says so.
  assert.equal(holdPartial('| not a table\nwords'), '| not a table\nwords')
  assert.equal(holdPartial('Run:\n```s'), 'Run:')
  assert.equal(holdPartial('Run:\n```sh\nls\n``'), 'Run:\n```sh\nls')
  assert.equal(holdPartial('```sh\n| a | b'), '```sh\n| a | b')
  assert.equal(holdPartial('Plain words'), 'Plain words')
})

test('a fence nested in a list is drawn as a code block, so it gets its file header too', () => {
  assert.deepEqual(splitCodeFences('- step\n  ```sh\n  npm i\n  ```\n- next'), [
    { kind: 'text', source: '- step' },
    { kind: 'code', source: '  npm i', lang: 'sh' },
    { kind: 'text', source: '- next' },
  ])
  // A shorter or different marker does not close a longer fence.
  assert.deepEqual(splitCodeFences('````md\n```\ninner\n```\n````'), [
    { kind: 'code', source: '```\ninner\n```', lang: 'md' },
  ])
})

test('an image alone on its line becomes its own part; one inside a sentence or a fence does not', () => {
  assert.deepEqual(splitCodeFences('Look:\n![The page](shots/home.png "Home")\nDone.'), [
    { kind: 'text', source: 'Look:' },
    { kind: 'image', src: 'shots/home.png', alt: 'The page' },
    { kind: 'text', source: 'Done.' },
  ])
  assert.deepEqual(splitCodeFences('See ![x](a.png) here'), [{ kind: 'text', source: 'See ![x](a.png) here' }])
  assert.deepEqual(splitCodeFences('```md\n![x](a.png)\n```'), [{ kind: 'code', source: '![x](a.png)', lang: 'md' }])
})

test('a path the host does not find stays code, and a link to one keeps only its words', () => {
  const text = 'See `src/app.ts`, `other/telemetry.ts` and [the notes](docs/notes.md) or [site](https://example.com)'
  assert.deepEqual(markdownFileHrefs(text), ['src/app.ts', 'other/telemetry.ts', 'docs/notes.md'])
  assert.equal(
    nativeMarkdownSource(text, (href) => href === 'src/app.ts'),
    'See [src/app.ts](ramu-file:src%2Fapp.ts), `other/telemetry.ts` and the notes or [site](https://example.com)',
  )
  // While the host is asked nothing reads as a link; `@file` references are the person's own picks and stay.
  assert.equal(
    nativeMarkdownSource('Open @src/app.ts and `src/app.ts`', () => false),
    'Open [@src/app.ts](ramu-file:src%2Fapp.ts) and `src/app.ts`',
  )
  assert.deepEqual(markdownFileHrefs('```\n`src/app.ts`\n```\n`[x](a/b.ts)`'), [])
})

test('Copy as Markdown gives back references, file paths and links as written, not the view’s own links', () => {
  const written =
    'Read @src/app.ts with $review, then `src/lib/a.ts` and [the guide](docs/guide.md). See https://x.dev.'
  assert.equal(copiedMarkdown(nativeMarkdownSource(written)), written)
  assert.equal(copiedMarkdown(quoteLink('Use a queue here', 0)), 'Use a queue here')
  assert.equal(copiedMarkdown('A ==match== here', true), 'A match here')
  assert.equal(copiedMarkdown('Keep a == b == c'), 'Keep a == b == c')
})

test('a pull request in a sent message is drawn as a chip and copies back as its web link', () => {
  const url = 'https://github.com/acme/app/pull/12'
  const drawn = pullRequestChipLink(`[#12 Add login](${url})`, url)
  assert.equal(drawn, `[#12 Add login](ramu-pull-request:${encodeURIComponent(url)})`)
  assert.equal(copiedMarkdown(`See ${drawn} now`), `See [#12 Add login](${url}) now`)
  // A thread link reads the same everywhere, so it copies as it is.
  assert.equal(copiedMarkdown('[Fix login](ramu-thread:task-1)'), '[Fix login](ramu-thread:task-1)')
})
