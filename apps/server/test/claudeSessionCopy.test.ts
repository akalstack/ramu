import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claudeSessionCopy } from '../src/providers/adapters/claude-code'

describe('claudeSessionCopy', () => {
  const login = () => mkdtempSync(join(tmpdir(), 'ramu-claude-login-'))
  const id = '0b6c1a52-1111-4c3e-9d6f-2a8e5d7c9f10'

  it("copies a session's transcript, its side files and file history into the other login", () => {
    const a = login(),
      b = login()
    mkdirSync(join(a, 'projects', '-work-repo', id, 'subagents'), { recursive: true })
    writeFileSync(join(a, 'projects', '-work-repo', `${id}.jsonl`), '{"type":"user"}\n')
    writeFileSync(join(a, 'projects', '-work-repo', id, 'subagents', 'agent-1.jsonl'), 'side\n')
    mkdirSync(join(a, 'file-history', id), { recursive: true })
    writeFileSync(join(a, 'file-history', id, 'snap@v1'), 'old\n')
    const copy = claudeSessionCopy(id, { CLAUDE_CONFIG_DIR: a }, { CLAUDE_CONFIG_DIR: b })
    expect(copy).toBeTypeOf('function')
    // Nothing is written until the session's process has stopped and the copy runs.
    expect(existsSync(join(b, 'projects'))).toBe(false)
    writeFileSync(join(a, 'projects', '-work-repo', `${id}.jsonl`), '{"type":"user"}\n{"type":"assistant"}\n')
    copy!()
    expect(readFileSync(join(b, 'projects', '-work-repo', `${id}.jsonl`), 'utf8')).toContain('assistant')
    expect(existsSync(join(b, 'projects', '-work-repo', id, 'subagents', 'agent-1.jsonl'))).toBe(true)
    expect(existsSync(join(b, 'file-history', id, 'snap@v1'))).toBe(true)
  })

  it('offers nothing when the session is not on disk, the login is the same, or the id is not a plain name', () => {
    const a = login(),
      b = login()
    expect(claudeSessionCopy(id, { CLAUDE_CONFIG_DIR: a }, { CLAUDE_CONFIG_DIR: b })).toBeNull()
    expect(claudeSessionCopy(id, { CLAUDE_CONFIG_DIR: a }, { CLAUDE_CONFIG_DIR: a })).toBeNull()
    expect(claudeSessionCopy('../escape', { CLAUDE_CONFIG_DIR: a }, { CLAUDE_CONFIG_DIR: b })).toBeNull()
  })
})
