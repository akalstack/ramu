// What a background command the provider runs has printed. Claude Code writes it to a file of its own and tells only the
// agent where, in the result of the call that started it. That text can also hold what a command printed, so a path in
// it proves nothing: the file is opened only when its place and name are the ones this thread's own command has.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, normalize } from 'node:path'
import type { CommandOutput } from '@ramu/shared/api'
import type { AgentEvent } from '@ramu/shared/types'
import type { Db } from '../db'

/** The most of an output one read returns: its end, where a running command is. */
export const MAX_COMMAND_OUTPUT = 256_000
const OUTPUT_PATH = /Output is being written to: (\/\S+?\.output)(?=[\s.]|$)/g
const COMMAND_ID = /^[A-Za-z0-9_-]{1,64}$/

export interface CommandFile {
  path: string
  commandId: string
  /** The provider sessions this thread has run. */
  providerSessions: ReadonlySet<string>
}

function tempRoots(): Set<string> {
  const roots = new Set<string>()
  for (const root of [process.env.CLAUDE_CODE_TMPDIR, '/tmp', tmpdir()]) {
    try {
      if (root) roots.add(realpathSync(root))
    } catch {
      // A folder that is not there holds no output.
    }
  }
  return roots
}

/**
 * Whether the path is `<temp>/claude-<uid>/<project>/<session>/tasks/<command>.output`, with no link on the way and in
 * a folder only this user can write to.
 */
function isCommandFile({ path, commandId, providerSessions }: CommandFile, roots: ReadonlySet<string>): boolean {
  const uid = process.getuid?.()
  if (uid === undefined || !COMMAND_ID.test(commandId)) return false
  if (!isAbsolute(path) || normalize(path) !== path || basename(path) !== `${commandId}.output`) return false
  const tasks = dirname(path)
  const session = dirname(tasks)
  const owned = dirname(dirname(session))
  if (basename(tasks) !== 'tasks' || !providerSessions.has(basename(session))) return false
  if (basename(owned) !== `claude-${uid}`) return false
  try {
    // Resolved, so a temp folder that is itself a link (macOS's /tmp) still matches, and no folder below it can be one.
    const folder = realpathSync(owned)
    if (!roots.has(dirname(folder)) || realpathSync(tasks) !== `${folder}${tasks.slice(owned.length)}`) return false
    const stat = lstatSync(folder)
    return stat.isDirectory() && stat.uid === uid && (stat.mode & 0o022) === 0
  } catch {
    return false
  }
}

/** The end of a command's output file, or null when it is not that command's own file or cannot be read. */
export function readCommandFile(
  file: CommandFile,
  max = MAX_COMMAND_OUTPUT,
  roots: ReadonlySet<string> = tempRoots(),
): CommandOutput | null {
  if (!isCommandFile(file, roots)) return null
  let fd: number | undefined
  try {
    // Never through a link, and never waiting on a pipe put in the file's place.
    fd = openSync(file.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.nlink !== 1) return null
    const start = Math.max(0, stat.size - max)
    const buffer = Buffer.alloc(stat.size - start)
    const read = readSync(fd, buffer, 0, buffer.length, start)
    let bytes = buffer.subarray(0, read)
    if (start > 0) {
      // Begins at a whole line, or at least at a whole character.
      const line = bytes.indexOf(0x0a)
      if (line >= 0 && line < bytes.length - 1) bytes = bytes.subarray(line + 1)
      else while (bytes.length && (bytes[0]! & 0xc0) === 0x80) bytes = bytes.subarray(1)
    }
    return { output: bytes.toString('utf8'), truncated: start > 0 }
  } catch {
    return null
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** What a background command of this thread has printed; null when there is no such command, or nothing to read. */
export function commandOutput(db: Db, sessionId: string, commandId: string): CommandOutput | null {
  if (!COMMAND_ID.test(commandId)) return null
  const row = db
    .prepare(
      "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.agentId') = ? ORDER BY seq DESC LIMIT 1",
    )
    .get(sessionId, commandId) as { event: string } | undefined
  const task = row && (JSON.parse(row.event) as Extract<AgentEvent, { kind: 'agent' }>)
  if (!task || task.taskType !== 'local_bash' || !task.background || !task.toolUseId) return null
  const results = db
    .prepare(
      "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.toolUseId') = ? AND json_extract(event, '$.kind') = 'tool-result'",
    )
    .all(sessionId, task.toolUseId) as { event: string }[]
  const providerSessions = new Set(
    (
      db
        .prepare(
          "SELECT DISTINCT json_extract(event, '$.providerSessionId') AS id FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'init'",
        )
        .all(sessionId) as { id: string | null }[]
    ).flatMap(({ id }) => (id ? [id] : [])),
  )
  for (const result of results) {
    const { content, summary } = JSON.parse(result.event) as Extract<AgentEvent, { kind: 'tool-result' }>
    const said = [summary, ...(content ?? []).map((item) => (item.type === 'text' ? item.text : ''))].join('\n')
    for (const [, path] of said.matchAll(OUTPUT_PATH)) {
      const output = readCommandFile({ path: path!, commandId, providerSessions })
      if (output) return output
    }
  }
  return null
}
