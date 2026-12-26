import { expect, it } from 'vitest'
import {
  LOG_ROW_CHARACTERS,
  lineCount,
  logRows,
  needsMoreThan,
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

it('counts lines as people do and leaves short text whole', () => {
  expect(lineCount('')).toBe(0)
  expect(lineCount('a\nb\n')).toBe(2)
  expect(needsMoreThan('a\nb\nc', 3)).toBe(false)
  expect(needsMoreThan('a\nb\nc\nd', 3)).toBe(true)
  expect(needsMoreThan('a'.repeat(400), 3)).toBe(true)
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
  expect(toolAsk('[1,2]', false)).toEqual({ fields: [], text: '[1,2]' })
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
