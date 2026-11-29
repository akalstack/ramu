import { execFileSync } from 'node:child_process'
import { chmodSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commandOutput, readCommandFile } from '../src/agent/commandOutput'
import type { Db } from '../src/db'

const SESSION = '6b2796c1-d909-4f6d-b565-cd60e6518fe2'
const uid = process.getuid?.()
let root: string
let tasks: string
const place = (id: string, text: string) => {
  const path = join(tasks, `${id}.output`)
  writeFileSync(path, text)
  return path
}
const read = (path: string, commandId = 'b1', max?: number, session = SESSION) =>
  readCommandFile({ path, commandId, providerSessions: new Set([session]) }, max, new Set([root]))

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-command-')))
  tasks = join(root, `claude-${uid}`, '-project', SESSION, 'tasks')
  mkdirSync(tasks, { recursive: true, mode: 0o700 })
  vi.stubEnv('CLAUDE_CODE_TMPDIR', root)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

describe.skipIf(uid === undefined)('a background command’s output', () => {
  it('reads the command’s own file, whole or empty', () => {
    expect(read(place('b1', 'one\ntwo\n'))).toEqual({ output: 'one\ntwo\n', truncated: false })
    expect(read(place('b1', ''))).toEqual({ output: '', truncated: false })
  })

  it('returns the end of a long output from a whole line, and never half a character', () => {
    expect(read(place('b1', 'first line\nsecond\nthird\n'), 'b1', 10)).toEqual({
      output: 'third\n',
      truncated: true,
    })
    for (const max of [4, 5, 6, 7, 8]) {
      const result = read(place('b1', '😀😀😀😀'), 'b1', max)!
      expect(result.truncated).toBe(true)
      expect(result.output).toMatch(/^(😀)+$/u)
    }
  })

  it('refuses any file but that command’s own, whatever a command printed', () => {
    const own = place('b1', 'mine')
    const other = place('b2', 'another command')
    const secret = join(root, 'b1.output')
    writeFileSync(secret, 'secret')
    for (const path of [
      other,
      secret,
      '/etc/passwd',
      'b1.output',
      join(tasks, 'sub', 'b1.output'),
      `${tasks}/../tasks/b1.output`,
      `${tasks}//b1.output`,
      `${dirname(tasks)}/b1.output`,
    ])
      expect(read(path), path).toBeNull()
    expect(read(own, 'b1', undefined, 'another-session')).toBeNull()
    expect(read(own, '../b1')).toBeNull()
    // The right shape in a place that is not a temp folder.
    expect(
      readCommandFile(
        { path: own, commandId: 'b1', providerSessions: new Set([SESSION]) },
        undefined,
        new Set(['/nowhere']),
      ),
    ).toBeNull()
  })

  it('refuses links, pipes, folders and a folder others can write to', () => {
    const secret = join(root, 'secret')
    writeFileSync(secret, 'secret')
    const path = join(tasks, 'b1.output')
    symlinkSync(secret, path)
    expect(read(path)).toBeNull()
    rmSync(path)
    linkSync(secret, path)
    expect(read(path)).toBeNull()
    rmSync(path)
    // Opening a pipe nothing writes to would otherwise wait for ever.
    execFileSync('mkfifo', [path])
    expect(read(path)).toBeNull()
    rmSync(path)
    mkdirSync(path)
    expect(read(path)).toBeNull()
    rmSync(path, { recursive: true })
    place('b1', 'mine')
    chmodSync(join(root, `claude-${uid}`), 0o777)
    expect(read(path)).toBeNull()
    chmodSync(join(root, `claude-${uid}`), 0o700)
    expect(read(path)?.output).toBe('mine')
    // A linked folder on the way leads somewhere else.
    const elsewhere = join(root, 'elsewhere')
    mkdirSync(elsewhere)
    writeFileSync(join(elsewhere, 'b1.output'), 'secret')
    rmSync(tasks, { recursive: true })
    symlinkSync(elsewhere, tasks)
    expect(read(path)).toBeNull()
  })

  it('answers only for a background command of the thread that ran it', () => {
    const db: Db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE agent_events(session_id TEXT, seq INTEGER, event TEXT)')
    const path = place('b1', 'live output')
    const secret = join(root, 'b9.output')
    writeFileSync(secret, 'secret')
    const add = (session: string, seq: number, event: object) =>
      db
        .prepare('INSERT INTO agent_events(session_id,seq,event) VALUES(?,?,?)')
        .run(session, seq, JSON.stringify(event))
    add('s', 1, { kind: 'init', model: 'm', cwd: '/', providerSessionId: SESSION })
    const task = {
      kind: 'agent',
      agentId: 'b1',
      toolUseId: 't1',
      taskType: 'local_bash',
      name: 'Run',
      status: 'running',
    }
    add('s', 2, { ...task, background: false })
    // A foreground command's output is its own result.
    expect(commandOutput(db, 's', 'b1')).toBeNull()
    add('s', 3, { ...task, background: true })
    expect(commandOutput(db, 's', 'b1')).toBeNull()
    add('s', 4, {
      kind: 'tool-result',
      toolUseId: 't1',
      isError: false,
      summary: 'Command running…',
      content: [
        {
          type: 'text',
          // A command can print the same words before it moves to the background.
          text: `Output is being written to: ${secret}. Output is being written to: /etc/passwd\nCommand running in background with ID: b1. Output is being written to: ${path}. You will be notified.`,
        },
      ],
    })
    expect(commandOutput(db, 's', 'b1')).toEqual({ output: 'live output', truncated: false })
    expect(commandOutput(db, 'other-thread', 'b1')).toBeNull()
    expect(commandOutput(db, 's', 'b2')).toBeNull()
    expect(commandOutput(db, 's', '../b1')).toBeNull()
    add('s', 5, { ...task, agentId: 'a1', taskType: 'local_agent', background: true })
    expect(commandOutput(db, 's', 'a1')).toBeNull()
    // Removed from the host, as temp folders are in time.
    rmSync(path)
    expect(commandOutput(db, 's', 'b1')).toBeNull()
    db.close()
  })
})
