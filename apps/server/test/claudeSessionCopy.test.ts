import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claudeProjectFolder, claudeSessionCopy, claudeSessionFollow } from '../src/providers/adapters/claude-code'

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

describe('claudeSessionFollow', () => {
  const login = () => mkdtempSync(join(tmpdir(), 'ramu-claude-login-'))
  const id = '0b6c1a52-2222-4c3e-9d6f-2a8e5d7c9f10'

  it('makes a session of a renamed folder resumable under the new folder, keeping the original', () => {
    const home = login()
    const from = '/Users/me/Ramu/New chat',
      to = '/Users/me/Ramu/Plan the Bali trip'
    // Claude keeps a folder's sessions under its path with every character but letters and digits a dash.
    expect(claudeProjectFolder(from)).toBe('-Users-me-Ramu-New-chat')
    mkdirSync(join(home, 'projects', '-Users-me-Ramu-New-chat', id, 'subagents'), { recursive: true })
    writeFileSync(join(home, 'projects', '-Users-me-Ramu-New-chat', `${id}.jsonl`), '{"type":"user"}\n')
    writeFileSync(join(home, 'projects', '-Users-me-Ramu-New-chat', id, 'subagents', 'agent-1.jsonl'), 'side\n')
    expect(claudeSessionFollow(id, from, to, { CLAUDE_CONFIG_DIR: home })).toBe(true)
    const moved = join(home, 'projects', '-Users-me-Ramu-Plan-the-Bali-trip')
    expect(readFileSync(join(moved, `${id}.jsonl`), 'utf8')).toContain('user')
    expect(existsSync(join(moved, id, 'subagents', 'agent-1.jsonl'))).toBe(true)
    expect(existsSync(join(home, 'projects', '-Users-me-Ramu-New-chat', `${id}.jsonl`))).toBe(true)
  })

  it('says it cannot when the session is not there, a name is one Claude shortens, or the id is not plain', () => {
    const home = login()
    const env = { CLAUDE_CONFIG_DIR: home }
    expect(claudeSessionFollow(id, '/a/New chat', '/a/Plan', env)).toBe(false)
    mkdirSync(join(home, 'projects', '-a-New-chat'), { recursive: true })
    writeFileSync(join(home, 'projects', '-a-New-chat', `${id}.jsonl`), '{}\n')
    expect(claudeSessionFollow(id, '/a/New chat', `/a/${'x'.repeat(220)}`, env)).toBe(false)
    expect(claudeSessionFollow('../escape', '/a/New chat', '/a/Plan', env)).toBe(false)
    expect(claudeSessionFollow(id, '/a/New chat', '/a/Plan', env)).toBe(true)
  })
})
