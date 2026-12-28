import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve: (specifier, context, next) => next(specifier === './markdown' ? './markdown.ts' : specifier, context),
})
const { messageText, tableCsv } = await import('../src/runtime/messageText.ts')

test('a message reads as plain words: list numbers, code and table cells stay, marks and link addresses go', () => {
  const message = [
    '## Plan for **today**',
    '',
    '3. Open [the guide](docs/guide.md)',
    '4. Run `npm **test**`',
    '   - keep snake_case_names and 2 * 3 * 4',
    '- [x] done',
    '',
    '| Name | Price |',
    '|:--|--:|',
    '| Tea \\| hot | *5* |',
    '| A<br>B | |',
    '',
    '```sh',
    'ls *.md',
    '```',
    '> Said **once**',
  ].join('\n')
  assert.equal(
    messageText(message),
    [
      'Plan for today',
      '',
      '3. Open the guide',
      '4. Run npm **test**',
      '  • keep snake_case_names and 2 * 3 * 4',
      '[x] done',
      '',
      'Name\tPrice',
      'Tea | hot\t5',
      'A B\t',
      '',
      'ls *.md',
      '',
      'Said once',
    ].join('\n'),
  )
})

test('escaped marks, entities, pictures and bare links read as they are drawn', () => {
  assert.equal(messageText('\\*not bold\\* &amp; ~~old~~ __new__'), '*not bold* & old new')
  assert.equal(messageText('See ![shot](a.png) at <https://x.dev/a_b_c>'), 'See shot at https://x.dev/a_b_c')
  assert.equal(messageText('[**Bold** `a_b`](https://x.dev)'), 'Bold a_b')
})

test('a table copies as CSV a spreadsheet reads: quotes, commas and line breaks are kept inside their cell', () => {
  const table = '| Name | Note |\n| --- | --- |\n| Tea, hot | say "hi" |\n| A<br>B | `x\\|y` |\n| only |'
  assert.equal(tableCsv(table), 'Name,Note\r\n"Tea, hot","say ""hi"""\r\n"A\nB",x|y\r\nonly,')
  assert.equal(tableCsv('No table here'), '')
})
