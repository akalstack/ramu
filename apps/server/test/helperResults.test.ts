import { describe, expect, it } from 'vitest'
import { parseResultSchema, readResult } from '../src/agent/helperResults'

const schema = parseResultSchema({
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    passed: { type: 'boolean' },
    level: { type: 'string', enum: ['low', 'high'] },
  },
  required: ['files', 'passed'],
})

describe('helper results', () => {
  it('accepts an object of typed properties and refuses anything else with a reason', () => {
    expect(() => parseResultSchema({ type: 'string' })).toThrow(/returns must be/)
    expect(() => parseResultSchema({ type: 'object', properties: { a: { type: 'date' } } })).toThrow(/properties\.a/)
    expect(() => parseResultSchema({ type: 'object', properties: { a: { type: 'array' } } })).toThrow(/returns must be/)
    expect(() => parseResultSchema({ type: 'object', properties: { a: { type: 'string', pattern: '.*' } } })).toThrow(
      /returns must be/,
    )
    const wide = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`p${i}`, { type: 'string' }]))
    expect(() => parseResultSchema({ type: 'object', properties: wide })).toThrow(/at most 40/)
    const big = { type: 'object', properties: { a: { type: 'string', description: 'x'.repeat(9000) } } }
    expect(() => parseResultSchema(big)).toThrow(/too large/)
    let deep: Record<string, unknown> = { type: 'string' }
    for (let i = 0; i < 6; i++) deep = { type: 'object', properties: { a: deep } }
    expect(() => parseResultSchema(deep)).toThrow(/nests too deeply/)
  })

  it('reads the last fenced block, a bare object, or one inside prose, and keeps the prose as the report', () => {
    const reply =
      'Ran the suite.\n```json\n{"files":["a.ts"],"passed":false}\n```\nDone.\n```json\n{"files":[],"passed":true}\n```'
    expect(readResult(reply, schema)).toEqual({
      ok: true,
      result: { files: [], passed: true },
      report: 'Ran the suite.\n```json\n{"files":["a.ts"],"passed":false}\n```\nDone.',
    })
    expect(readResult('{"files":["b"],"passed":true}', schema)).toMatchObject({ ok: true, report: '' })
    expect(readResult('Result: {"files":["b"],"passed":true} as asked', schema)).toMatchObject({
      ok: true,
      result: { files: ['b'], passed: true },
      report: 'Result:  as asked',
    })
  })

  it('says what does not match, or that no object was found', () => {
    const wrong = readResult('```json\n{"files":"a.ts","passed":true}\n```', schema)
    expect(wrong.ok).toBe(false)
    expect(!wrong.ok && wrong.error).toMatch(/files/)
    expect(readResult('```json\n{"files":[],"passed":true,"level":"mid"}\n```', schema).ok).toBe(false)
    expect(readResult('All good, nothing to add.', schema)).toEqual({
      ok: false,
      error: 'no JSON object was found in the last message',
      missing: true,
    })
  })
})
