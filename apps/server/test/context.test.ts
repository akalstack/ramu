import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync, realpathSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { discoverMcpServers, discoverSkills, withContext } from '../src/context'
import type { Workspace } from '../src/workspace/workspace'
let root: string, cwd: string, ws: Workspace
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-context-'))
  cwd = join(root, 'project')
  mkdirSync(cwd)
  cwd = realpathSync(cwd)
  ws = {
    getBinding: (_task: string, repo: string) => {
      if (repo !== 'repo') throw new Error('Repository outside scope')
      return { cwd, repoName: 'Project' }
    },
    agentScope: () => ({ cwd, additionalDirs: [], covers: [cwd] }),
    readScope: () => ({ cwd, additionalDirs: [], covers: [cwd] }),
    getRepository: (repo: string) => {
      if (repo !== 'other') throw new Error(`Unknown repository ${repo}`)
      return { id: 'other', projectId: 'p2', name: 'API', root: '/elsewhere/api' }
    },
  } as unknown as Workspace
  writeFileSync(join(cwd, 'notes.md'), 'Saved content')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))
it('sends the unsaved buffer and names its origin without changing disk content', async () => {
  const result = await withContext(ws, 'task', 'Use the open tab', [
    { repoId: 'repo', path: 'notes.md', source: 'tab', content: 'Unsaved content' },
  ])
  expect(result).toContain('Unsaved content')
  expect(result).toContain('tab, editor buffer')
  expect(result).not.toContain('Saved content')
})
it('still sends the message when an open tab names a file an agent has since deleted', async () => {
  const result = await withContext(ws, 'task', 'Is it fixed?', [
    { repoId: 'repo', path: 'notes.md', source: 'tab' },
    { repoId: 'repo', path: 'assets/logo.svg', source: 'tab' },
  ])
  expect(result).toContain('Saved content')
  expect(result).toContain(`"path":${JSON.stringify(join(cwd, 'assets/logo.svg'))},"source":"tab, no longer exists"`)
})
it('reads nothing past the thread’s folders, naming such files for the agent to read itself', async () => {
  writeFileSync(join(root, 'private.md'), 'Outside scope')
  symlinkSync(join(root, 'private.md'), join(cwd, 'escape.md'))
  await expect(
    withContext(ws, 'task', 'Read it', [{ repoId: 'repo', path: '../private.md', source: 'mention', content: 'x' }]),
  ).rejects.toThrow()
  // A link out of the project and a tab from another project are named, never read, so the message still sends.
  const result = await withContext(ws, 'task', 'Read them', [
    { repoId: 'repo', path: 'escape.md', source: 'mention', content: 'Supplied' },
    { repoId: 'other', path: 'docs/plan.md', source: 'tab' },
  ])
  expect(result).not.toContain('Outside scope')
  expect(result).not.toContain('Supplied')
  expect(result).toContain(`"path":${JSON.stringify(join(cwd, 'escape.md'))}`)
  expect(result).toContain(`"path":${JSON.stringify(join('/elsewhere/api', 'docs/plan.md'))}`)
  // A saved draft can name a removed repository; it is named as given, with no path guessed.
  const removed = await withContext(ws, 'task', 'Read it', [{ repoId: 'unknown', path: 'notes.md', source: 'mention' }])
  expect(removed).toContain('"path":"notes.md","source":"file from a removed repository"')
  expect(removed).not.toContain('Saved content')
})
it('names a tab opened outside the project by its absolute path without reading it', async () => {
  const result = await withContext(ws, 'task', 'Continue the plan', [
    { repoId: 'host-files', path: 'Volumes/Drive/plans/plan.md', source: 'tab', content: 'Must not be sent' },
  ])
  expect(result).toContain('/Volumes/Drive/plans/plan.md')
  expect(result).toContain('"referenceOnly":true')
  expect(result).not.toContain('Must not be sent')
})
it('marks bounded context as truncated instead of silently pretending it is complete', async () => {
  const result = await withContext(ws, 'task', 'Summarize', [
    { repoId: 'repo', path: 'notes.md', source: 'tab', content: 'a'.repeat(70000) },
  ])
  expect(result).toContain('"truncated":true')
  expect(result.length).toBeLessThan(61000)
})
it('lists inactive tabs without reading their content, including binary files', async () => {
  writeFileSync(join(cwd, 'binary.bin'), Buffer.from([0, 1, 2]))
  const result = await withContext(ws, 'task', 'Read relevant files', [
    { repoId: 'repo', path: 'notes.md', source: 'tab', referenceOnly: true, content: 'Must not be sent' },
    { repoId: 'repo', path: 'binary.bin', source: 'tab', referenceOnly: true },
  ])
  expect(result).toContain('Project/notes.md')
  expect(result).toContain('Project/binary.bin')
  expect(result).toContain('"referenceOnly":true')
  expect(result).not.toContain('Saved content')
  expect(result).not.toContain('Must not be sent')
})
it('sends selected diff text with its range and side instead of reading a full diff', async () => {
  const result = await withContext(ws, 'task', 'Explain this selection', [
    {
      repoId: 'repo',
      path: 'notes.md',
      source: 'tab',
      diff: { staged: false },
      content: 'Selected unsaved text',
      selection: { startLine: 2, startColumn: 1, endLine: 3, endColumn: 5, side: 'modified' },
    },
  ])
  expect(result).toContain('Selected unsaved text')
  expect(result).toContain('"startLine":2')
  expect(result).toContain('"side":"modified"')
  expect(result).not.toContain('Saved content')
})
it('still includes full explicit file content and validates reference-only paths', async () => {
  const result = await withContext(ws, 'task', 'Explain the mentioned file', [
    { repoId: 'repo', path: 'notes.md', source: 'mention', referenceOnly: true },
  ])
  expect(result).toContain('Saved content')
  await expect(
    withContext(ws, 'task', 'Read tabs', [
      { repoId: 'repo', path: '../private.md', source: 'tab', referenceOnly: true },
    ]),
  ).rejects.toThrow()
})
it('discovers nearest project skills first and shows folded descriptions', async () => {
  const skill = (base: string, description: string) => {
    const folder = join(base, '.agents', 'skills', 'ramu-test-context-skill')
    mkdirSync(folder, { recursive: true })
    writeFileSync(
      join(folder, 'SKILL.md'),
      `---\nname: ramu-test-context-skill\ndescription: >\n  ${description}\n  Continue the description.\n---\nInstructions\n`,
    )
  }
  skill(root, 'Parent skill.')
  skill(cwd, 'Project skill.')
  const entry = discoverSkills(ws.agentScope('task')).find((s) => s.name === 'ramu-test-context-skill')!
  expect(entry.path).toContain(join(cwd, '.agents'))
  expect(entry.description).toBe('Project skill. Continue the description.')
  const prompt = await withContext(
    ws,
    'task',
    '$ramu-test-context-skill',
    [],
    [{ name: entry.name, description: 'Managed copy', path: '/managed/copy/SKILL.md' }],
  )
  expect(prompt).toContain(entry.path)
  expect(prompt).not.toContain('/managed/copy/SKILL.md')
})
it('discovers skills inside repositories nested under the agent folder', () => {
  const repo = join(cwd, 'child-repo'),
    folder = join(repo, '.claude', 'skills', 'ramu-test-child-skill')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, 'SKILL.md'),
    '---\nname: ramu-test-child-skill\ndescription: Child repo skill.\n---\nBody\n',
  )
  const names = discoverSkills({ cwd, additionalDirs: [], covers: [repo] }).map((s) => s.name)
  expect(names).toContain('ramu-test-child-skill')
})
it('merges MCP servers from covered repositories without duplicates', () => {
  const repo = join(cwd, 'child-repo'),
    other = join(root, 'other')
  mkdirSync(repo, { recursive: true })
  mkdirSync(other)
  const write = (dir: string, mcpServers: object) =>
    writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers }))
  write(cwd, { db: { command: 'db-mcp', args: ['--x'] } })
  write(repo, {
    db: { command: 'other' },
    alias: { command: 'db-mcp', args: ['--x'] },
    docs: { url: 'https://d' },
    ramu: { url: 'x' },
  })
  write(other, { docs2: { url: 'https://d' }, extra: { command: 'extra' } })
  const found = discoverMcpServers({ cwd, additionalDirs: [], covers: [cwd, repo, other] }, (name) => name === 'ramu')
  expect(Object.keys(found).sort()).toEqual(['db', 'docs', 'extra'])
  expect(found.db).toEqual({ command: 'db-mcp', args: ['--x'] })
})
it('describes a changed picture in a diff tab instead of sending its bytes as empty text', async () => {
  execFileSync('git', ['init', '-q'], { cwd })
  writeFileSync(join(cwd, 'shot.png'), Buffer.from('89504e470d0a1a0a0000000d', 'hex'))
  const result = await withContext(ws, 'task', 'What changed?', [
    { repoId: 'repo', path: 'shot.png', source: 'tab', diff: { staged: false } },
  ])
  expect(result).toContain('Image changed; contents not included. Before: does not exist. After: 12 bytes.')
  expect(result).not.toContain('Before:\\n')
})
it('sends a message with a binary file open or added, naming it by path instead of failing', async () => {
  // Audio, a PDF with no NUL byte near its start, and a binary file with no telling extension.
  writeFileSync(join(cwd, 'voice.wav'), Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0]))
  writeFileSync(join(cwd, 'paper.pdf'), '%PDF-1.7\nplain header')
  writeFileSync(join(cwd, 'blob'), Buffer.from([0xff, 0xfe, 0x41]))
  const result = await withContext(ws, 'task', 'it has a hiss at the end, remove it', [
    // What an older app sends for the active tab, and what a saved message sends again on Retry.
    { repoId: 'repo', path: 'voice.wav', source: 'tab', referenceOnly: false },
    { repoId: 'repo', path: 'paper.pdf', source: 'mention' },
    { repoId: 'repo', path: 'blob', source: 'mention' },
  ])
  expect(result).toContain('it has a hiss at the end, remove it')
  for (const path of ['voice.wav', 'paper.pdf', 'blob'])
    expect(result).toContain(`"path":${JSON.stringify(join(cwd, path))}`)
  expect(result).not.toContain('"content"')
})
it('names files past the context budget by path instead of refusing the message', async () => {
  const result = await withContext(
    ws,
    'task',
    'Compare them',
    ['a', 'b', 'c', 'd']
      .map((name) => ({ repoId: 'repo', path: `${name}.md`, source: 'mention' as const, content: 'x'.repeat(70000) }))
      .concat({
        repoId: 'repo',
        path: 'notes.md',
        source: 'mention' as const,
        content: 'Left out',
      }),
  )
  expect(result).toContain(`"path":${JSON.stringify(join(cwd, 'notes.md'))}`)
  expect(result).not.toContain('Left out')
})
