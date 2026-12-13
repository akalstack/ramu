import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { ramuDataDir } from './ramuFiles'

/**
 * What one tool result may put into an agent's context. Long test and build logs are the main cost: the first lines
 * say what ran and the last say how it ended, so the head and tail stay and the middle goes to a file the agent can
 * read or grep. 150 lines each way covers a typical failure summary; 12 KB each way (about 6,000 tokens in all) keeps a
 * log of very long lines just as small, and stays under Claude Code's own 30,000-character Bash limit, so Ramu's cut
 * is the one that applies.
 */
export const TOOL_OUTPUT_BUDGET = { headLines: 150, tailLines: 150, headBytes: 12_000, tailBytes: 12_000 } as const

/**
 * The most a result Ramu already cut can hold: the budget plus its marker line. A runtime's own cut (Codex, OpenCode) is
 * set to this, so it never cuts such a result again, which would drop the marker from the middle.
 */
export const TOOL_OUTPUT_CEILING = {
  lines: TOOL_OUTPUT_BUDGET.headLines + TOOL_OUTPUT_BUDGET.tailLines + 1,
  bytes: TOOL_OUTPUT_BUDGET.headBytes + TOOL_OUTPUT_BUDGET.tailBytes + 1024,
} as const

/** The ceiling in tokens, for a runtime that only takes tokens (Codex); three bytes a token leaves room for any text. */
export const TOOL_OUTPUT_TOKENS = Math.ceil(TOOL_OUTPUT_CEILING.bytes / 3)

/** Full outputs a thread keeps: older ones go as new ones are saved. */
const FILES_PER_THREAD = 50
/** A thread folder untouched this long is removed when the service starts. */
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000

const bytes = (text: string) => Buffer.byteLength(text, 'utf8')

/** The longest start of `text` within `limit` UTF-8 bytes, never splitting a character. */
function fitStart(text: string, limit: number): string {
  if (bytes(text) <= limit) return text
  const buffer = Buffer.from(text, 'utf8')
  let end = limit
  while (end > 0 && (buffer[end]! & 0xc0) === 0x80) end--
  return buffer.subarray(0, end).toString('utf8')
}

/** The longest end of `text` within `limit` UTF-8 bytes, never splitting a character. */
function fitEnd(text: string, limit: number): string {
  if (bytes(text) <= limit) return text
  const buffer = Buffer.from(text, 'utf8')
  let start = buffer.length - limit
  while (start < buffer.length && (buffer[start]! & 0xc0) === 0x80) start++
  return buffer.subarray(start).toString('utf8')
}

const lineCount = (text: string) => (text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0)

const size = (count: number) =>
  count < 1024
    ? `${count} bytes`
    : count < 1024 * 1024
      ? `${(count / 1024).toFixed(1)} KB`
      : `${(count / 1024 / 1024).toFixed(1)} MB`

/**
 * `text` cut to the budget's head and tail with a marker line in between, or null when it already fits. `save` stores
 * the whole text and returns where; when it throws, the marker says the full output could not be kept.
 */
export function capText(text: string, save: (full: string) => string): string | null {
  const budget = TOOL_OUTPUT_BUDGET
  const lines = text.split('\n')
  if (lines.length <= budget.headLines + budget.tailLines && bytes(text) <= budget.headBytes + budget.tailBytes)
    return null
  const head = fitStart(lines.slice(0, budget.headLines).join('\n'), budget.headBytes)
  const tail = fitEnd(lines.slice(-budget.tailLines).join('\n'), budget.tailBytes)
  const cut = text.slice(head.length, text.length - tail.length)
  let where: string
  try {
    where = `The full output (${lineCount(text)} lines) is in ${save(text)}; read or grep that file for the rest.`
  } catch {
    where = 'The full output could not be saved.'
  }
  return `${head}\n[… ${lineCount(cut.replace(/^\n|\n$/g, ''))} lines (${size(bytes(cut))}) cut from the middle. ${where} …]\n${tail}`
}

/** Where a thread's cut tool outputs are kept, one folder per thread. Removed with the thread and after a week idle. */
export class ToolOutputFiles {
  constructor(readonly root: string) {}

  private folder(taskId: string): string {
    // Thread ids are UUIDs or short prefixed keys; anything else must not choose a path.
    if (!/^[\w:-]{1,100}$/.test(taskId)) throw new Error('Invalid thread id.')
    return join(this.root, taskId.replace(/:/g, '_'))
  }

  /** Saves `text` for `taskId` and returns its path; `label` (a tool name) only makes the file name easier to read. */
  save(taskId: string, label: string, text: string): string {
    const folder = this.folder(taskId)
    mkdirSync(folder, { recursive: true })
    const name = `${Date.now()}-${label.replace(/[^\w-]+/g, '_').slice(0, 40) || 'output'}-${randomUUID().slice(0, 8)}.txt`
    const path = join(folder, name)
    writeFileSync(path, text, { mode: 0o600 })
    this.trim(folder)
    return path
  }

  /** Whether `path` is one of this thread's saved outputs, so reading it needs no approval. */
  holds(taskId: string, path: string): boolean {
    try {
      return dirname(resolve(path)) === resolve(this.folder(taskId))
    } catch {
      return false
    }
  }

  private trim(folder: string): void {
    const files = readdirSync(folder).sort()
    for (const name of files.slice(0, Math.max(0, files.length - FILES_PER_THREAD)))
      rmSync(join(folder, name), { force: true })
  }

  removeTask(taskId: string): void {
    try {
      rmSync(this.folder(taskId), { recursive: true, force: true })
    } catch {}
  }

  /** Removes thread folders nothing was saved to for a week; a deleted thread's folder goes with it already. */
  prune(now = Date.now()): void {
    let folders: string[]
    try {
      folders = readdirSync(this.root)
    } catch {
      return
    }
    for (const name of folders) {
      const path = join(this.root, name)
      try {
        if (now - statSync(path).mtimeMs > RETENTION_MS) rmSync(path, { recursive: true, force: true })
      } catch {}
    }
  }
}

/** An MCP tool result with each long text part cut to the budget, or the same object when nothing needed cutting. */
export function capToolResult(result: CallToolResult, save: (full: string) => string): CallToolResult {
  let changed = false
  const content = result.content.map((part) => {
    if (part.type !== 'text') return part
    const capped = capText(part.text, save)
    if (capped === null) return part
    changed = true
    return { ...part, text: capped }
  })
  return changed ? { ...result, content } : result
}

let shared: ToolOutputFiles | undefined
/** The service's store, in its data folder. */
export function toolOutputFiles(): ToolOutputFiles {
  const root = join(ramuDataDir(), 'tool-output')
  if (!shared || shared.root !== root) shared = new ToolOutputFiles(root)
  return shared
}
