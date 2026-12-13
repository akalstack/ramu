import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  TOOL_OUTPUT_BUDGET,
  TOOL_OUTPUT_CEILING,
  ToolOutputFiles,
  capText,
  capToolResult,
} from '../src/agent/toolOutputCap'
import { createCanUseTool, toolOutputHooks } from '../src/agent/permissions'
import { ToolRegistry } from '../src/agent/toolRegistry'
import { codexOutputLimit } from '../src/providers/codex'

let dir: string
let files: ToolOutputFiles
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-tool-output-'))
  files = new ToolOutputFiles(join(dir, 'tool-output'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const log = (count: number, width = 20) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1} ${'x'.repeat(width)}`).join('\n')

describe('capText', () => {
  it('leaves output within the budget alone', () => {
    expect(capText(log(300), () => 'unused')).toBeNull()
  })

  it('keeps the first and last lines of a long log and saves the whole of it', () => {
    const text = log(5000)
    const capped = capText(text, (full) => files.save('task-1', 'Bash', full))!
    const lines = capped.split('\n')
    expect(lines[0]).toBe(`line 1 ${'x'.repeat(20)}`)
    expect(lines[TOOL_OUTPUT_BUDGET.headLines - 1]).toMatch(/^line 150 /)
    expect(lines.at(-1)).toMatch(/^line 5000 /)
    expect(lines).toHaveLength(TOOL_OUTPUT_BUDGET.headLines + TOOL_OUTPUT_BUDGET.tailLines + 1)
    const marker = lines[TOOL_OUTPUT_BUDGET.headLines]!
    expect(marker).toMatch(/^\[… 4700 lines \([\d.]+ KB\) cut from the middle\. The full output \(5000 lines\) is in /)
    const path = /is in (.+); read or grep/.exec(marker)![1]!
    expect(readFileSync(path, 'utf8')).toBe(text)
    expect(files.holds('task-1', path)).toBe(true)
    expect(files.holds('task-2', path)).toBe(false)
  })

  it('holds a few very long lines to the byte budget without splitting a character', () => {
    const text = 'é'.repeat(100_000)
    const capped = capText(text, () => '/saved')!
    expect(Buffer.byteLength(capped)).toBeLessThan(TOOL_OUTPUT_BUDGET.headBytes + TOOL_OUTPUT_BUDGET.tailBytes + 300)
    expect(capped).not.toContain('�')
    expect(capped).toContain('is in /saved;')
  })

  it('fits a cut result under the ceiling Codex and OpenCode are given, so they never cut it again', () => {
    const path = join(dir, 'a'.repeat(200), 'output.txt')
    for (const text of [log(5000), log(5000, 400), 'x'.repeat(200_000)]) {
      const capped = capText(text, () => path)!
      expect(Buffer.byteLength(capped)).toBeLessThanOrEqual(TOOL_OUTPUT_CEILING.bytes)
      expect(capped.split('\n').length).toBeLessThanOrEqual(TOOL_OUTPUT_CEILING.lines)
    }
  })

  it('still cuts when the full output cannot be saved', () => {
    const capped = capText(log(1000), () => {
      throw new Error('disk full')
    })!
    expect(capped).toContain('The full output could not be saved.')
  })
})

describe('ToolOutputFiles', () => {
  it('keeps the newest outputs of a thread and removes them with the thread', () => {
    for (let i = 0; i < 55; i++) files.save('task-1', 'Bash', `output ${i}`)
    const folder = join(dir, 'tool-output', 'task-1')
    expect(readdirSync(folder)).toHaveLength(50)
    files.removeTask('task-1')
    expect(existsSync(folder)).toBe(false)
  })

  it('prunes thread folders left idle for a week', () => {
    files.save('old', 'Bash', 'a')
    files.save('new', 'Bash', 'b')
    const weekAgo = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000
    utimesSync(join(dir, 'tool-output', 'old'), weekAgo, weekAgo)
    files.prune()
    expect(readdirSync(join(dir, 'tool-output'))).toEqual(['new'])
  })

  it('refuses a thread id that could name another folder', () => {
    expect(() => files.save('../escape', 'Bash', 'a')).toThrow()
  })
})

describe('Claude', () => {
  const post = (tool_name: string, tool_response: unknown) =>
    toolOutputHooks((label, text) => files.save('task-1', label, text)).PostToolUse![0]!.hooks[0]!(
      {
        hook_event_name: 'PostToolUse',
        tool_name,
        tool_input: {},
        tool_response,
        tool_use_id: 'u',
        session_id: 's',
        transcript_path: '',
        cwd: dir,
      } as HookInput,
      'u',
      { signal: new AbortController().signal },
    )

  it('cuts a long Bash result and leaves short ones and other tools as they are', async () => {
    const result = (await post('Bash', { stdout: log(2000), stderr: 'warning', interrupted: false })) as {
      hookSpecificOutput: { updatedToolOutput: { stdout: string; stderr: string; interrupted: boolean } }
    }
    const output = result.hookSpecificOutput.updatedToolOutput
    expect(output.stdout).toContain('cut from the middle')
    expect(output.stdout).toMatch(/line 2000 x+$/)
    expect(output.stderr).toBe('warning')
    expect(output.interrupted).toBe(false)
    expect(await post('Bash', { stdout: 'ok', stderr: '' })).toEqual({})
    expect(await post('Read', { file: { content: log(2000) } })).toEqual({})
  })

  it('opens a saved output without a card', async () => {
    const path = files.save('task-1', 'Bash', 'full')
    const canUseTool = createCanUseTool({
      settings: { access: 'ask' } as never,
      pending: new Map(),
      record: () => {},
      setState: () => {},
      savedOutput: (target) => files.holds('task-1', target),
    })
    const options = { signal: new AbortController().signal, suggestions: [], toolUseID: 't' } as never
    expect(await canUseTool('Read', { file_path: path }, options)).toMatchObject({ behavior: 'allow' })
  })
})

describe('Ramu tools', () => {
  it('cut a long result for every provider and pass short ones through', async () => {
    const registry = new ToolRegistry(new McpServer({ name: 'ramu', version: '0' }), true, undefined, {
      deliver: (name, result) => capToolResult(result, (text) => files.save('task-1', name, text)),
    })
    registry.server.registerTool('long_status', {}, () => ({ content: [{ type: 'text', text: log(3000) }] }))
    registry.server.registerTool('short_status', {}, () => ({ content: [{ type: 'text', text: 'fine' }] }))
    const long = await registry.invoke('long_status', {}, undefined)
    expect((long.content[0] as { text: string }).text).toContain('cut from the middle')
    expect(await registry.invoke('short_status', {}, undefined)).toEqual({ content: [{ type: 'text', text: 'fine' }] })
  })
})

describe('Codex', () => {
  it('sets its tool output cut unless the person configured one', () => {
    expect(codexOutputLimit({ CODEX_HOME: join(dir, 'none') })).toEqual(['tool_output_token_limit=8342'])
    const home = join(dir, 'codex')
    mkdirSync(home)
    writeFileSync(join(home, 'config.toml'), 'tool_output_token_limit = 20000\n')
    expect(codexOutputLimit({ CODEX_HOME: home })).toEqual([])
  })
})
