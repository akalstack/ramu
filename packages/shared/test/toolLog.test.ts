import { expect, it } from 'vitest'
import {
  LOG_ROW_CHARACTERS,
  lineCount,
  logRows,
  failureText,
  readsAsProse,
  showAllLabel,
  toolPreview,
  diffLines,
  toolAsk,
  toolInputText,
  toolOutput,
  toolOutputLines,
  toolOutputText,
} from '../src/chat/toolLog'
import { withoutToolPictures } from '../src/chat/toolPictures'
import type { AgentEvent } from '../src/types'

it('reads what a call returned from what was saved, not from its short summary', () => {
  const output = toolOutput(
    [
      { type: 'text', text: 'one\ntwo' },
      { type: 'image', mimeType: 'image/png', data: 'AAAA' },
      { type: 'terminal', terminalId: 't', output: 'three' },
    ],
    'one…',
  )
  expect(toolOutputText(output.parts)).toBe('one\ntwo\nthree')
  expect(toolOutputLines(output.parts)).toBe(3)
  expect(output.shortened).toBeUndefined()
})

it('says when only a shortened copy was saved, and never for a whole one', () => {
  expect(toolOutput(undefined, `${'a'.repeat(400)}…`).shortened).toBe(true)
  expect(toolOutput([], `Exit code 1\n…\n${'a'.repeat(390)}`).shortened).toBe(true)
  expect(toolOutput(undefined, 'Saved…').shortened).toBeUndefined()
  expect(toolOutput(undefined, 'a'.repeat(5000)).shortened).toBeUndefined()
  expect(toolOutput(undefined, undefined)).toEqual({ parts: [] })
})

it('knows how many lines an output left on the host has, and does not guess for an older host', () => {
  const text = 'line\n'.repeat(1000)
  const brief = withoutToolPictures('s', 4, {
    kind: 'tool-result',
    toolUseId: 'call',
    summary: 'line',
    isError: false,
    content: [{ type: 'text', text }],
  } as AgentEvent)
  const { parts } = toolOutput(brief.kind === 'tool-result' ? brief.content : undefined, 'line')
  expect(parts[0]!.more).toBeTruthy()
  expect(parts[0]!.text.length).toBeLessThan(text.length)
  expect(toolOutputLines(parts)).toBe(1000)
  expect(toolOutputLines([{ text: 'start', more: 'ref' }])).toBeNull()
})

it('shows a shell command as it runs, with its other options, and leaves every other input as it was sent', () => {
  const input = JSON.stringify({ command: 'cd app\npnpm test', description: 'Run tests', timeout: 600000 }, null, 2)
  expect(toolInputText(input, true)).toBe('cd app\npnpm test\n\ntimeout: 600000')
  expect(toolInputText('{"command":"ls"}', true)).toBe('ls')
  expect(toolInputText(input, false)).toBe(input)
  expect(toolInputText('{"platform":"ios","reason":"Verify scroll"}', false)).toBe(
    JSON.stringify({ platform: 'ios', reason: 'Verify scroll' }, null, 2),
  )
  for (const other of ['ls -la', '{"command":["ls"]}', '["ls"]', '{"command":', 'null'])
    expect(toolInputText(other, true)).toBe(other)
  expect(toolInputText(undefined, true)).toBeUndefined()
})

it('keeps every character of a long line, split into rows without breaking an emoji', () => {
  const line = `${'a'.repeat(LOG_ROW_CHARACTERS - 1)}😀${'b'.repeat(LOG_ROW_CHARACTERS * 2)}`
  const rows = logRows(`first\r\n${line}\n\nlast\n`)
  expect(rows.map((row) => row.line).filter(Boolean)).toEqual([1, 2, 3, 4])
  const long = rows.slice(
    1,
    rows.findIndex((row) => row.line === 3),
  )
  expect(long.length).toBeGreaterThan(2)
  expect(long.map((row) => row.text).join('')).toBe(line)
  for (const row of long) {
    expect(row.text.length).toBeLessThanOrEqual(LOG_ROW_CHARACTERS)
    expect(row.text).not.toMatch(/[\uD800-\uDBFF]$|^[\uDC00-\uDFFF]/)
  }
  expect(logRows('')).toEqual([])
  expect(logRows('\n')).toEqual([{ line: 1, text: '' }])
})

it('counts lines as people do', () => {
  expect(lineCount('')).toBe(0)
  expect(lineCount('a\nb\n')).toBe(2)
})

it('reads what a call was given as its command with options, or as named fields', () => {
  expect(toolAsk('{"command":"pnpm test","description":"Run tests","timeout":600000}', true)).toEqual({
    command: 'pnpm test',
    fields: [{ name: 'Timeout', value: '600000' }],
  })
  expect(toolAsk('ls -la', true)).toEqual({ command: 'ls -la', fields: [] })
  expect(toolAsk('{"file_path":"/a.ts","headLimit":5,"glob":"","edits":[{"a":1}]}', false)).toEqual({
    fields: [
      { name: 'File path', value: '/a.ts' },
      { name: 'Head limit', value: '5' },
      { name: 'Edits', value: JSON.stringify([{ a: 1 }], null, 2) },
    ],
  })
  expect(toolAsk('*** Begin Patch', false)).toEqual({ fields: [], text: '*** Begin Patch' })
  expect(toolAsk('[1,2]', false)).toEqual({ fields: [], text: '[\n  1,\n  2\n]', source: '[1,2]' })
  expect(toolAsk(undefined, true)).toBeUndefined()
})

it('marks the added and removed lines of a printed diff and nothing beside it', () => {
  const text = [
    '--- a list',
    '- not a removed line',
    'diff --git a/cart.js b/cart.js',
    '--- a/cart.js',
    '+++ b/cart.js',
    '@@ -1,3 +1,3 @@',
    ' let sum = 0',
    '-old',
    '+new',
    '\\ No newline at end of file',
    ' return sum',
    '- after the hunk',
    '+ also after',
  ].join('\n')
  expect([...diffLines(text)]).toEqual([
    [7, 'del'],
    [8, 'add'],
  ])
  expect(diffLines('- one\n+ two').size).toBe(0)
  expect(diffLines(`@@ -1 +1 @@\n-a\n+b\n${'x'.repeat(70_000)}`).size).toBe(0)
})

const PROSE =
  'The command finished, but the server it started is still running in the background and will stop by itself.'

it('previews the start of a text and says when there is more, and how many lines the whole has', () => {
  const say = (text: string, values: Record<string, string> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key: string) => values[key]!)
  const seventy = Array.from({ length: 70 }, (_, at) => `line ${at + 1}`).join('\n')
  const long = toolPreview(seventy, 6)
  expect(long).toMatchObject({ cut: true, lines: 70, prose: false })
  expect(lineCount(long.text)).toBe(6)
  expect(showAllLabel(long, say)).toBe('Show all 70 lines')
  // Exactly as long as the preview: nothing is hidden, so nothing is offered.
  expect(toolPreview('a\nb\nc\n', 3)).toEqual({ text: 'a\nb\nc', cut: false, lines: 3, prose: false })
  expect(toolPreview('', 6)).toMatchObject({ text: '', cut: false })
  // One line too long to draw is cut too, with no count to give, and never inside a character.
  const wide = toolPreview(`${'a'.repeat(299)}😀${'b'.repeat(500)}`, 6)
  expect(wide.text).toBe(`${'a'.repeat(299)}…`)
  expect(showAllLabel(wide, say)).toBe('Show all')
  // Only the start of a long output is here: the count is the whole's, or unknown.
  expect(toolPreview('a\nb', 6, 900)).toMatchObject({ cut: true, lines: 900 })
  expect(showAllLabel(toolPreview('a\nb', 6, null), say)).toBe('Show all')
})

it('wraps sentences and keeps the lines of code, lists of files and logs', () => {
  expect(readsAsProse(PROSE)).toBe(true)
  for (const text of [
    'short',
    "import { FlatList, Pressable, ScrollView, Text } from 'react-native'",
    '    const shown = Children.toArray(children).filter((child) => child !== null)',
    '/Volumes/Drive/Projects/ramu/apps/mobile/src/components/ToolLog.tsx',
    '-rw-r--r--  1 someone  staff  12043 Dec 27 12:57 apps/mobile/src/components/ToolLog.tsx',
  ])
    expect(readsAsProse(text), text).toBe(false)
  expect(toolPreview(PROSE, 6)).toMatchObject({ text: PROSE, cut: false, prose: true })
  expect(toolPreview(PROSE.repeat(20), 3).cut).toBe(true)
  expect(toolPreview(PROSE, 3, undefined, false).prose).toBe(false)
})

it('starts a failure with its exit code, then the end of what it printed', () => {
  const steps = Array.from({ length: 20 }, (_, at) => `step ${at}`)
  expect(failureText(['Exit code 1', ...steps, '', 'boom'].join('\n'), 3)).toBe('Exit code 1\nstep 19\nboom')
  expect(failureText([...steps, 'boom'].join('\n'), 2)).toBe('step 19\nboom')
  expect(failureText('Exit code 1\n\nboom\n')).toBe('Exit code 1\nboom')
})
