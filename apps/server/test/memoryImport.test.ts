import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { MemoryImportTool, Project } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'
import { openDb } from '../src/db'
import { MemoryService } from '../src/memory/memory'
import { importableSkills, importSources, MAX_IMPORT_NOTES, previewImport } from '../src/memory/memoryImport'
import { Workspace } from '../src/workspace/workspace'

let home: string
const write = (path: string, text: string) => {
  const full = join(home, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
  return full
}
const database = (path: string, sql: string) => {
  const full = write(path, '')
  const db = new DatabaseSync(full)
  db.exec(sql)
  db.close()
  return full
}
const project = (id: string, name: string, extra: Partial<Project> = {}): Project => ({
  id,
  name,
  root: null,
  createdAt: 0,
  ...extra,
})
const preview = (tool: MemoryImportTool, projects: Project[] = [], known = new Set<string>()) =>
  previewImport({ tool }, known, projects, importSources({}, home, 'linux'))
const chosen = (path: string, known = new Set<string>()) => previewImport({ tool: 'file', path }, known, [])

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ramu-import-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('finds only the tools whose memories are here, where each was told to keep them', () => {
  expect(importSources({}, home, 'linux')).toEqual([])
  write('.hermes/skills/x/SKILL.md', '')
  expect(importSources({}, home, 'linux')).toEqual([])
  write('.hermes/profiles/work/memories/MEMORY.md', 'One')
  write('mem/claude-mem.db', '')
  expect(importSources({ CLAUDE_MEM_DATA_DIR: '~/mem' }, home, 'linux')).toEqual([
    { tool: 'hermes', path: join(home, '.hermes') },
    { tool: 'claude-mem', path: join(home, 'mem', 'claude-mem.db') },
  ])
  write('AppData/Local/hermes/memories/USER.md', 'Me')
  expect(importSources({}, home, 'win32')[0]!.path).toBe(join(home, 'AppData', 'Local', 'hermes'))
})

it('reads every Hermes entry, over several lines and in each profile, and what is about the person as that', () => {
  write('.hermes/memories/USER.md', 'Prefers short answers')
  write('.hermes/memories/MEMORY.md', '**Deploys** run from CI.\nNever by hand.\n§\nCosts are in §4 of the plan')
  write('.hermes/profiles/work/memories/MEMORY.md', 'The work host is called atlas')
  expect(preview('hermes').notes.map((note) => [note.kind, note.title, note.content])).toEqual([
    ['user', 'Prefers short answers', 'Prefers short answers'],
    ['reference', 'Deploys run from CI.', '**Deploys** run from CI.\nNever by hand.'],
    ['reference', 'Costs are in §4 of the plan', 'Costs are in §4 of the plan'],
    ['reference', 'The work host is called atlas', 'The work host is called atlas'],
  ])
})

it('reads OpenClaw’s lasting notes by heading, and leaves its daily logs', () => {
  write(
    '.openclaw/workspace/MEMORY.md',
    '# Memory\n\n## Servers\nStaging is `s1`.\n```sh\n# not a heading\n```\n\n## Empty\n',
  )
  write('.openclaw/workspace/memory/2026-11-30.md', 'Today I did a thing')
  expect(preview('openclaw').notes).toMatchObject([
    { title: 'Servers', content: 'Staging is `s1`.\n```sh\n# not a heading\n```', kind: 'reference' },
  ])
})

it('reads claude-mem, newest first, with its facts, and knows its project here', () => {
  database(
    '.claude-mem/claude-mem.db',
    `CREATE TABLE observations (id INTEGER PRIMARY KEY, project TEXT, text TEXT, type TEXT, title TEXT, subtitle TEXT, facts TEXT, narrative TEXT, concepts TEXT);
     INSERT INTO observations VALUES (1, 'old', 'Plain text only', 'change', NULL, NULL, NULL, NULL, NULL);
     INSERT INTO observations VALUES (2, 'shop', NULL, 'decision', 'Use Postgres', NULL, '["One writer"]', 'SQLite locked up.', '["database"]');`,
  )
  expect(preview('claude-mem', [project('p1', 'Store', { root: '/work/Shop' })]).notes).toEqual([
    {
      group: 'shop',
      projectId: 'p1',
      kind: 'project',
      title: 'Use Postgres',
      content: 'SQLite locked up.\n\n- One writer',
      tags: ['decision', 'database'],
    },
    expect.objectContaining({ group: 'old', projectId: null, title: 'Plain text only', content: 'Plain text only' }),
  ])
  // Two projects could be meant, so neither is guessed.
  expect(preview('claude-mem', [project('a', 'shop'), project('b', 'Shop')]).notes[0]!.projectId).toBeNull()
})

it('reads the Engram notes that still stand, and personal ones for every project', () => {
  database(
    '.engram/engram.db',
    `CREATE TABLE observations (id INTEGER PRIMARY KEY, type TEXT, title TEXT, content TEXT, project TEXT, scope TEXT, deleted_at TEXT, superseded_by_sync_id TEXT);
     INSERT INTO observations VALUES (1, 'bugfix', 'Kept', 'Still true', 'app', 'project', NULL, NULL);
     INSERT INTO observations VALUES (2, 'bugfix', 'Deleted', 'Gone', 'app', 'project', '2026-01-01', NULL);
     INSERT INTO observations VALUES (3, 'bugfix', 'Replaced', 'Old', 'app', 'project', NULL, 'x');
     INSERT INTO observations VALUES (4, 'preference', 'Mine', 'Likes tabs', 'app', 'personal', NULL, NULL);`,
  )
  expect(preview('engram').notes.map((note) => [note.title, note.kind, note.group])).toEqual([
    ['Mine', 'user', null],
    ['Kept', 'project', 'app'],
  ])
})

it('reads a folder of Markdown notes without following links out of it', () => {
  write(
    'basic-memory/auth.md',
    '---\ntitle: Auth design\ntags: [auth, 7]\n---\n# Auth design\n\n- [decision] Use sessions #auth',
  )
  write('basic-memory/.obsidian/plugin.md', 'Hidden')
  write('outside/private.md', 'Not chosen')
  symlinkSync(join(home, 'outside'), join(home, 'basic-memory', 'link'))
  expect(preview('basic-memory').notes).toMatchObject([
    { title: 'Auth design', content: '- [decision] Use sessions #auth', tags: ['auth'] },
  ])
})

it('reads the MCP memory server’s graph and Ramu’s own notes file by what is in them', () => {
  const graph = write(
    'memory.jsonl',
    [
      { type: 'entity', name: 'Ana', entityType: 'person', observations: ['Reviews releases'] },
      { type: 'relation', from: 'Ana', to: 'Shop', relationType: 'maintains' },
    ]
      .map((record) => JSON.stringify(record))
      .join('\n') + '\nbroken',
  )
  expect(chosen(graph).notes).toMatchObject([
    { title: 'Ana', content: '- Reviews releases\n- Ana maintains Shop', tags: ['person'] },
  ])
  const notes = write(
    'notes.json',
    JSON.stringify({
      notes: [{ title: 'T', content: 'C', kind: 'feedback', project: 'Shop' }, { content: 'D', kind: '?' }, 4],
    }),
  )
  expect(chosen(notes).notes).toMatchObject([
    { title: 'T', content: 'C', kind: 'feedback', group: 'Shop' },
    { title: 'D', content: 'D', kind: 'reference', group: null },
  ])
})

it('explains a path it cannot read, and reads a path only for a file the person names', () => {
  expect(() => chosen('notes.md')).toThrow('full path')
  expect(() => chosen(join(home, 'missing.md'))).toThrow('no file or folder')
  expect(() => chosen(write('a.pdf', 'x'))).toThrow('Choose a .md')
  expect(() => chosen(database('other.db', 'CREATE TABLE other (id)'))).toThrow('claude-mem and Engram')
  const file = write('private.md', 'Text')
  expect(() => previewImport({ tool: 'hermes', path: file }, new Set(), [], [])).toThrow('not on this host')
})

it('leaves out credentials, notes Ramu has and repeats, and splits or holds back what does not fit', () => {
  const entries = ['Use  PNPM', 'use pnpm', 'Already here', 'api_key = abcdef1234567890']
  write('.hermes/memories/MEMORY.md', entries.join('\n§\n'))
  expect(preview('hermes', [], new Set(['already here']))).toMatchObject({
    notes: [{ content: 'Use  PNPM' }],
    existing: 2,
    secrets: 1,
    more: 0,
  })
  // A credential across the point where a long note would be cut is still found.
  const long = chosen(write('cut.md', `# Keys\n${'a'.repeat(3_990)} ghp_${'b'.repeat(36)}`))
  expect(long).toMatchObject({ notes: [], secrets: 1 })
  const split = chosen(write('long.md', `# Long\n${'word '.repeat(1_500)}`)).notes
  expect(split.map((note) => note.title)).toEqual(['Long (1)', 'Long (2)'])
  expect(split.every((note) => note.content.length <= 4_000)).toBe(true)
  const many = Array.from({ length: MAX_IMPORT_NOTES + 3 }, (_, index) => ({ content: `Note ${index}` }))
  const full = chosen(write('many.json', JSON.stringify({ notes: many })))
  expect([full.notes.length, full.more]).toEqual([MAX_IMPORT_NOTES, 3])
})

it('offers the person’s own skills, not the ones Hermes came with or got from its hub', () => {
  const skill = (path: string, name: string) =>
    write(join(path, 'SKILL.md'), `---\nname: ${name}\ndescription: Does ${name}\n---\nSteps`)
  skill('.hermes/skills/devops/mine', 'mine')
  skill('.hermes/skills/devops/bundled', 'bundled')
  skill('.hermes/skills/hub-one', 'hub-one')
  write('.hermes/skills/.bundled_manifest', 'bundled:abc\n')
  write('.hermes/skills/.hub/lock.json', JSON.stringify({ version: 1, installed: { 'hub-one': {} } }))
  write('.hermes/skills/broken/SKILL.md', 'no frontmatter')
  skill('.openclaw/skills/shared', 'shared')
  expect(importableSkills({}, home, 'linux')).toEqual([
    { tool: 'hermes', name: 'mine', description: 'Does mine', path: join(home, '.hermes/skills/devops/mine') },
    { tool: 'openclaw', name: 'shared', description: 'Does shared', path: join(home, '.openclaw/skills/shared') },
  ])
})

it('saves what was chosen as imported, once, and all or nothing', () => {
  const db = openDb(':memory:')
  let changed = 0
  const files = join(home, 'memory')
  const workspace = new Workspace(db, join(home, 'worktrees'))
  const agents = { analyze: async () => ({ message: '{}' }), list: () => [] } as unknown as AgentService
  const memory = new MemoryService(db, workspace, agents, () => changed++, files)
  const note = (content: string, extra = {}) => ({
    projectId: null,
    kind: 'reference' as const,
    title: content,
    content,
    ...extra,
  })
  try {
    expect(() => memory.importNotes('hermes', [note('Fine'), note('api_key = abcdef1234567890')])).toThrow(/credential/)
    expect(() => memory.importNotes('hermes', [note('Fine'), note('Lost', { projectId: 'gone' })])).toThrow('project')
    expect(memory.snapshot().memories).toEqual([])

    expect(memory.importNotes('hermes', [note('Fine', { importance: 5 }), note('fine')])).toEqual({
      added: 1,
      existing: 1,
    })
    const [saved] = memory.snapshot().memories
    expect(saved).toMatchObject({ importance: 4, source: { importedFrom: 'hermes', confirmed: false } })
    expect(changed).toBe(1)
    // One the person put away stays away.
    memory.archive(saved!.id, { actor: 'user' }, 'archived by you')
    expect(memory.importNotes('hermes', [note('Fine')])).toEqual({ added: 0, existing: 1 })
    expect(memory.contentKeys()).toEqual(new Set(['fine']))
  } finally {
    db.close()
  }
})

it('never changes the database it reads', () => {
  const path = database(
    '.engram/engram.db',
    "CREATE TABLE observations (id INTEGER PRIMARY KEY, title TEXT, content TEXT, scope TEXT, project TEXT); INSERT INTO observations VALUES (1, 'T', 'C', 'project', 'p');",
  )
  const before = readFileSync(path)
  preview('engram')
  expect(readFileSync(path).equals(before)).toBe(true)
})

it('reads Claude Code’s instructions and the notes it saved for each project, matched to the project by its folder', () => {
  write('.claude/CLAUDE.md', '# Style\nKeep answers short.\n')
  const root = join(home, 'Projects', 'shop-app')
  mkdirSync(root, { recursive: true })
  const encoded = root.replace(/[/.]/g, '-')
  write(`.claude/projects/${encoded}/memory/MEMORY.md`, '- [Deploys](deploys.md) — index only\n')
  write(
    `.claude/projects/${encoded}/memory/deploys.md`,
    '---\nname: deploys\ndescription: Deploy with pnpm ship, never by hand\nmetadata:\n  type: project\n---\n\nRun `pnpm ship`.\n\n**Why:** it migrates first.\n',
  )
  write(
    `.claude/projects/${encoded}/memory/me.md`,
    '---\nname: me\ndescription: The person reviews on a phone\ntype: user\n---\n\nKeep diffs small.\n',
  )
  write('.claude/projects/-gone-place-billing/memory/old.md', '---\ndescription: Old note\n---\n\nStill true.\n')
  expect(importSources({}, home, 'linux').map((source) => source.tool)).toContain('claude-code')
  const { notes } = preview('claude-code', [project('p1', 'Shop', { root }), project('p2', 'billing')])
  expect(notes).toHaveLength(4)
  // Folders are read in whatever order the system lists them.
  expect(notes.map(({ kind, group, projectId, title }) => ({ kind, group, projectId, title }))).toEqual(
    expect.arrayContaining([
      { kind: 'feedback', group: null, projectId: null, title: 'Style' },
      { kind: 'project', group: 'shop-app', projectId: 'p1', title: 'Deploy with pnpm ship, never by hand' },
      { kind: 'user', group: null, projectId: null, title: 'The person reviews on a phone' },
      // Its folder is gone: the last part of the name still finds the project.
      { kind: 'reference', group: 'billing', projectId: 'p2', title: 'Old note' },
    ]),
  )
  expect(notes.find((note) => note.group === 'shop-app')!.content).toContain('**Why:** it migrates first.')
})

it('reads Codex, Gemini CLI, OpenCode and Windsurf instructions, and each fact Gemini saved as its own note', () => {
  write('.codex/AGENTS.md', '# Tests\nRun the tests before committing.\n')
  write('.codex/AGENTS.override.md', '# Override\nThis one wins.\n')
  write(
    '.gemini/GEMINI.md',
    '# Tone\nBe brief.\n\n## Gemini Added Memories\n- The person prefers pnpm.\n- Their timezone is Asia/Jakarta.\n',
  )
  write('.config/opencode/AGENTS.md', 'Use tabs.\n')
  write('.codeium/windsurf/memories/global_rules.md', '# Language\nAnswer in English.\n')
  const found = importSources({}, home, 'linux').map((source) => source.tool)
  expect(found).toEqual(expect.arrayContaining(['codex', 'gemini', 'opencode', 'windsurf']))
  // Codex reads the override instead of AGENTS.md when there is one.
  expect(preview('codex').notes.map((note) => note.title)).toEqual(['Override'])
  expect(preview('gemini').notes.map(({ kind, title }) => [kind, title])).toEqual([
    ['feedback', 'Tone'],
    ['user', 'The person prefers pnpm.'],
    ['user', 'Their timezone is Asia/Jakarta.'],
  ])
  expect(preview('opencode').notes.map((note) => note.content)).toEqual(['Use tabs.'])
  expect(preview('windsurf').notes.map((note) => note.title)).toEqual(['Language'])
})

it('reads the Cursor app’s User Rules from its settings without changing them', () => {
  const path = database(
    '.config/Cursor/User/globalStorage/state.vscdb',
    "CREATE TABLE ItemTable (key TEXT, value BLOB); INSERT INTO ItemTable VALUES ('aicontext.personalContext', 'Always write tests first.')",
  )
  const before = readFileSync(path)
  expect(importSources({}, home, 'linux').map((source) => source.tool)).toContain('cursor')
  expect(preview('cursor').notes.map(({ kind, content }) => [kind, content])).toEqual([
    ['feedback', 'Always write tests first.'],
  ])
  expect(readFileSync(path)).toEqual(before)
})

it('offers skills from other agents once each, following links but not their own bundled ones', () => {
  const skill = (path: string, name: string) =>
    write(`${path}/SKILL.md`, `---\nname: ${name}\ndescription: ${name} things\n---\nDo ${name}.\n`)
  skill('.agents/skills/review', 'review')
  mkdirSync(join(home, '.claude', 'skills'), { recursive: true })
  // Claude Code reads the shared skill through a link: it is offered once.
  symlinkSync(join(home, '.agents', 'skills', 'review'), join(home, '.claude', 'skills', 'review'))
  skill('.claude/skills/deploy', 'deploy')
  skill('.codex/skills/.system/builtin', 'builtin')
  skill('.codex/skills/migrate', 'migrate')
  skill('.config/opencode/skills/lint', 'lint')
  skill('.cursor/skills/design', 'design')
  skill('.gemini/skills/search', 'search')
  const offered = importableSkills({}, home, 'linux').map((entry) => `${entry.tool}:${entry.name}`)
  expect(offered.sort()).toEqual([
    'claude-code:deploy',
    'claude-code:review',
    'codex:migrate',
    'cursor:design',
    'gemini:search',
    'opencode:lint',
  ])
})
