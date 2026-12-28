import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { join } from 'node:path'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { LearningService } from '../src/memory/learning'
import type { AgentService } from '../src/agent'
import type { MemoryService } from '../src/memory/memory'
import type { RepositoryReach } from '../src/workspace/agentRepositories'
import { ExternalSkills, SKILLS_CLI_VERSION } from '../src/memory/externalSkills'
import { readSkillFolder, safeSkillPath } from '../src/memory/skillFiles'
let db: Db, root: string, source: string, ws: Workspace, learning: LearningService, service: ExternalSkills
let staging = ''
const noRepository: RepositoryReach = {
  own: null,
  usual: [],
  apart: () => null,
  named: () => {
    throw new Error('No repository')
  },
  one: () => {
    throw new Error('No repository')
  },
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-installed-test-'))
  source = join(root, 'source')
  mkdirSync(join(source, 'references'), { recursive: true })
  mkdirSync(join(source, 'scripts'))
  writeFileSync(
    join(source, 'SKILL.md'),
    '---\nname: fixture\ndescription: A reusable test skill\nallowed-tools: Read\n---\nRead references/check.md.\n',
  )
  writeFileSync(join(source, 'references/check.md'), 'original reference')
  writeFileSync(join(source, 'scripts/run.py'), 'raise Exception("must never execute")')
  db = openDb(':memory:')
  ws = new Workspace(db, join(root, 'worktrees'))
  learning = new LearningService(db, ws, {} as AgentService, {} as MemoryService, join(root, 'managed'), () => {})
  service = new ExternalSkills(learning, ws)
  service.reach = () => noRepository
  vi.spyOn(service as unknown as { run(args: string[], cwd: string): Promise<string> }, 'run').mockImplementation(
    async (args, cwd) => {
      staging = cwd
      expect(cwd.startsWith(tmpdir())).toBe(true)
      expect(args.slice(-4)).toEqual(['-a', 'codex', '--copy', '-y'])
      const dir = join(cwd, '.agents', 'skills', 'fixture')
      mkdirSync(dir, { recursive: true })
      cpSync(source, dir, { recursive: true })
      return ''
    },
  )
})
// A refresh exports each provider account in its own event-loop turn, then relinks folders in one more.
const settled = async () => {
  for (let turn = 0; turn < 10; turn++) await new Promise<void>((resolve) => setImmediate(resolve))
}
afterEach(async () => {
  await settled()
  db.close()
  rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})
const stage = () => service.stage({ source, projectId: null })
it('stages without importing, requires the owning confirmation, and exports its files and scripts to every provider', async () => {
  const preview = await stage()
  expect(learning.skills()).toEqual([])
  expect(existsSync(staging)).toBe(false)
  expect(preview.files.find((f) => f.path === 'scripts/run.py')?.script).toBe(true)
  expect(() => service.confirm(preview.id, {}, 'foreign')).toThrow('belongs to another')
  const installed = service.confirm(preview.id)
  expect(installed.installation!.cliVersion).toBe(SKILLS_CLI_VERSION)
  expect(installed.installation!.files['scripts/run.py']).toBeDefined()
  for (const provider of ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'] as const) {
    const dir = learning.exportDir(null, provider, root)!
    const skill = join(dir, 'skills', 'ramu-fixture')
    expect(readFileSync(join(skill, 'SKILL.md'), 'utf8')).toContain('allowed-tools: Read')
    expect(readFileSync(join(skill, 'references/check.md'), 'utf8')).toBe('original reference')
    expect(existsSync(join(skill, 'scripts/run.py'))).toBe(true)
  }
  expect(() => service.confirm(preview.id)).toThrow('expired')
})
it('installs to the project and agents chosen in the review, and an update keeps them', async () => {
  const project = ws.createProject('Fixture')
  const preview = await stage()
  expect(() => service.confirm(preview.id, { providers: [] })).toThrow('at least one agent')
  const installed = service.confirm(preview.id, { projectId: project.id, providers: ['codex', 'claude-code'] })
  expect(installed).toMatchObject({ projectId: project.id, providers: ['claude-code', 'codex'] })
  const update = await service.stage({ source, projectId: project.id, updatingId: installed.id })
  const updated = service.confirm(update.id, { projectId: null, providers: ['cursor'] })
  expect(updated).toMatchObject({ projectId: project.id, providers: ['claude-code', 'codex'] })
  const everywhere = service.confirm((await stage()).id, {
    projectId: null,
    providers: ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'],
  })
  expect(everywhere.providers).toBeUndefined()
})
it('gives a safety read the instructions and every text file, scripts included', async () => {
  const preview = await stage()
  const { name, files } = service.auditFiles({ stageId: preview.id })
  expect(name).toBe('fixture')
  expect(files.map((file) => file.path).sort()).toEqual(['SKILL.md', 'references/check.md', 'scripts/run.py'])
  expect(files.find((file) => file.path === 'scripts/run.py')!.text).toContain('must never execute')
  expect(() => service.auditFiles({ stageId: preview.id }, 'foreign')).toThrow('expired')
})
it('stages an AI-cleaned copy under a new id, which installs with the cleaned files and without the removed ones', async () => {
  const preview = await stage()
  const markdown = service.auditFiles({ stageId: preview.id }).files.find((file) => file.path === 'SKILL.md')!.text
  const cleaned = service.restage(preview.id, {
    summary: 'Removed the script.',
    changed: [{ path: 'SKILL.md', text: `${markdown}\nCleaned.` }],
    removed: ['scripts/run.py'],
  })
  expect(cleaned.id).not.toBe(preview.id)
  expect(cleaned.cleaned).toEqual({
    summary: 'Removed the script.',
    changed: ['SKILL.md'],
    removed: ['scripts/run.py'],
  })
  expect(cleaned.files.map((file) => file.path)).not.toContain('scripts/run.py')
  expect(() => service.auditFiles({ stageId: preview.id })).toThrow('expired')
  expect(() => service.restage(cleaned.id, { summary: '', changed: [], removed: ['SKILL.md'] })).toThrow(
    'cannot remove',
  )
  expect(() =>
    service.restage(cleaned.id, {
      summary: '',
      changed: [{ path: 'SKILL.md', text: markdown.replace('name: fixture', 'name: other') }],
      removed: [],
    }),
  ).toThrow('renamed')
  const installed = service.confirm(cleaned.id)
  expect(installed.installation!.markdown).toContain('Cleaned.')
  expect(Object.keys(installed.installation!.files)).not.toContain('scripts/run.py')
})
it('updates from source with a diff, removes stale references, and rejects stale approvals', async () => {
  const first = service.confirm((await stage()).id)
  expect(first.installation!.files['scripts/run.py']).toBeDefined()
  rmSync(join(source, 'scripts'), { recursive: true })
  writeFileSync(join(source, 'references/check.md'), 'updated reference')
  const preview = await service.update(first.id)
  expect(preview.changes).toMatchObject({ changed: ['references/check.md'], removed: ['scripts/run.py'] })
  expect(learning.skills()[0]!.revision).toBe(1)
  const second = service.confirm(preview.id)
  const dir = learning.exportDir(null, 'codex', root)!
  expect(readFileSync(join(dir, 'skills/ramu-fixture/references/check.md'), 'utf8')).toBe('updated reference')
  expect(existsSync(join(dir, 'skills/ramu-fixture/scripts/run.py'))).toBe(false)
  const pending = await service.update(second.id)
  learning.control(second.id, 'disable')
  expect(() => service.confirm(pending.id)).toThrow('changed while awaiting')
})
it('disables and removes the skill from both the catalog and provider exports', async () => {
  const skill = service.confirm((await stage()).id)
  const dir = learning.exportDir(null, 'codex', root)!
  learning.control(skill.id, 'disable')
  expect(learning.catalog(null)).toEqual([])
  expect(existsSync(join(learning.exportDir(null, 'codex', root)!, 'skills/ramu-fixture'))).toBe(false)
  learning.control(skill.id, 'restore')
  service.remove(skill.id)
  expect(learning.skills()).toEqual([])
  expect(existsSync(join(learning.exportDir(null, 'codex', root)!, 'skills/ramu-fixture'))).toBe(false)
  expect(existsSync(join(dir, 'skills/ramu-fixture'))).toBe(false)
})
it('rejects symlinks, traversal, invalid names and oversized files before an import', async () => {
  for (const path of ['../x', '/x', 'x/../../y', 'C:/x', 'x\\y', '.env', 'x//y'])
    expect(safeSkillPath(path)).toBe(false)
  symlinkSync(join(source, 'references/check.md'), join(source, 'outside.md'))
  await expect(stage()).rejects.toThrow('symlinks')
  rmSync(join(source, 'outside.md'))
  writeFileSync(join(source, 'SKILL.md'), '---\nname: ../../unsafe\ndescription: test\n---\nbody')
  await expect(stage()).rejects.toThrow('kebab-case')
  expect(learning.skills()).toEqual([])
  writeFileSync(join(source, 'too-big.md'), Buffer.alloc(10 * 1024 * 1024 + 1))
  expect(() => readSkillFolder(source)).toThrow('limits')
})
it('moves scopes without exposing a project skill to another project and never auto-archives installs', async () => {
  const project = ws.createProject('Fixture'),
    other = ws.createProject('Other')
  const skill = service.confirm((await stage()).id)
  service.move(skill.id, project.id)
  expect(learning.catalog(other.id)).toEqual([])
  expect(learning.catalog(project.id)[0]!.name).toBe('fixture')
  // Even an unpinned installed skill is excluded from automatic archive hygiene.
  learning.write({ ...learning.skills()[0]!, pinned: false, updatedAt: 1, lastUsedAt: 1 })
  ;(learning as unknown as { hygiene(): void }).hygiene()
  expect(learning.skills()[0]!.status).toBe('active')
})
it('creates an authored skill that learning never changes, and copies instead of editing an installed one', async () => {
  const mine = service.create({
    name: 'review-checklist',
    description: 'Before merging',
    content: 'Check tests.',
    projectId: null,
  })
  expect(mine).toMatchObject({ pinned: true, changedBy: 'user', revision: 1, status: 'active' })
  expect(mine.installation).toBeUndefined()
  expect(() => service.create({ name: 'review-checklist', description: 'd', content: 'c', projectId: null })).toThrow(
    'already exists',
  )
  expect(() => service.create({ name: 'Bad Name', description: 'd', content: 'c', projectId: null })).toThrow(
    'lowercase',
  )
  expect(() => service.create({ name: 'x', description: 'd', content: 'c', projectId: 'nope' })).toThrow(
    'Unknown repository',
  )
  const edited = service.edit(mine.id, { content: 'Check tests and docs.' }, 1)
  expect(edited).toMatchObject({ revision: 2, content: 'Check tests and docs.', description: 'Before merging' })
  expect(() => service.edit(mine.id, { content: 'late' }, 1)).toThrow('changed since')
  const installed = service.confirm((await stage()).id)
  expect(() => service.edit(installed.id, { content: 'x' }, installed.revision)).toThrow('Copy it first')
  const copy = service.fork(installed.id)
  expect(copy).toMatchObject({
    name: 'fixture-copy',
    pinned: true,
    changedBy: 'user',
    content: installed.content.trim(),
  })
  expect(copy.installation).toBeUndefined()
  expect(learning.skills().find((s) => s.id === installed.id)).toMatchObject({ revision: installed.revision })
  // A second copy picks the next free name instead of failing.
  expect(service.fork(installed.id).name).toBe('fixture-copy-2')
  expect(service.fork(installed.id, 'mine').name).toBe('mine')
  service.remove(copy.id)
  expect(learning.skills().some((s) => s.id === copy.id)).toBe(false)
})

it('lets an agent write a skill only after the person has read and approved its text', async () => {
  type Handler = (args: Record<string, unknown>, extra: { signal?: AbortSignal }) => Promise<any>
  const tools: Record<string, Handler> = {}
  const asked: string[] = []
  const details: (string | undefined)[] = []
  let answers: string[] = []
  vi.spyOn(ws, 'projectIdOf').mockReturnValue('no-project')
  const agents = {
    get: () => ({ taskId: 'task', cwd: root }),
    askQuestion: async (_session: string, input: { questions: { question: string; detail?: string }[] }) => {
      asked.push(input.questions[0]!.question)
      details.push(input.questions[0]!.detail)
      return { answers: { choice: answers.shift() } }
    },
  } as unknown as AgentService
  service.register(
    { registerTool: (name: string, _def: unknown, handler: Handler) => (tools[name] = handler) } as never,
    agents,
    'session',
  )
  const input = { name: 'review-checklist', description: 'Before merging', content: 'Check tests.' }
  const call = async (args: Record<string, unknown>) => {
    const reply = await tools.skill_create!(args, {})
    return reply.isError ? { error: reply.content[0].text as string } : JSON.parse(reply.content[0].text)
  }

  answers = ['All repositories', 'Cancel']
  expect(await call(input)).toEqual({ cancelled: true })
  // The question is one line; the skill's text is shown below it.
  expect(asked[1]).toBe('Add the skill review-checklist?')
  expect(details[1]).toContain('Before merging')
  expect(details[1]).toContain('```markdown\nCheck tests.\n```')
  expect(learning.skills()).toHaveLength(0)

  answers = ['Add']
  const made = await call({ ...input, scope: 'user' })
  expect(made).toMatchObject({ name: 'review-checklist', repositoryId: null, status: 'active' })
  expect(learning.skills().find((s) => s.id === made.id)).toMatchObject({ pinned: true, changedBy: 'user' })
  expect(learning.skills().find((s) => s.id === made.id)!.installation).toBeUndefined()

  // A taken name, a project skill outside a project and a credential are refused before the person is asked.
  const before = asked.length
  expect((await call({ ...input, scope: 'user' })).error).toContain('already exists')
  expect((await call({ ...input, name: 'other', scope: 'repository' })).error).toContain('No repository')
  expect(
    (await call({ ...input, name: 'other', scope: 'user', content: 'Use ghp_abcdefghijklmnopqrstuvwxyz0123456789' }))
      .error,
  ).toContain('credential')
  // A description that only says what the skill does is sent back for a "Use when" trigger agents can match.
  expect(
    (await call({ ...input, name: 'other', scope: 'user', description: 'Adds or updates focused tests for a change.' }))
      .error,
  ).toContain('Use when')
  expect(asked).toHaveLength(before)
})

it("lets an agent change a skill after approval, saving an installed one as the person's own copy", async () => {
  type Handler = (args: Record<string, unknown>, extra: { signal?: AbortSignal }) => Promise<any>
  const tools: Record<string, Handler> = {}
  const asked: string[] = []
  const details: (string | undefined)[] = []
  let answers: string[] = []
  vi.spyOn(ws, 'projectIdOf').mockReturnValue('no-project')
  const agents = {
    get: () => ({ taskId: 'task', cwd: root }),
    askQuestion: async (_session: string, input: { questions: { question: string; detail?: string }[] }) => {
      asked.push(input.questions[0]!.question)
      details.push(input.questions[0]!.detail)
      return { answers: { choice: answers.shift() } }
    },
  } as unknown as AgentService
  service.register(
    { registerTool: (name: string, _def: unknown, handler: Handler) => (tools[name] = handler) } as never,
    agents,
    'session',
  )
  const call = async (tool: string, args: Record<string, unknown>) => {
    const reply = await tools[tool]!(args, {})
    return reply.isError ? { error: reply.content[0].text as string } : JSON.parse(reply.content[0].text)
  }
  const own = service.create({ name: 'worklog', description: 'Fill worklogs', content: 'Old.', projectId: null })
  const installed = await stage().then((preview) => service.confirm(preview.id, {}))

  expect((await call('skill_find', {})).skills.map((s: { name: string; kind: string }) => [s.name, s.kind])).toEqual(
    expect.arrayContaining([
      ['worklog', 'yours'],
      [installed.name, 'installed'],
    ]),
  )
  expect(await call('skill_find', { id: own.id })).toMatchObject({ kind: 'yours', content: 'Old.', revision: 1 })
  // A search lists the matching skills here even when the external catalog cannot be reached.
  vi.spyOn(service, 'find').mockRejectedValue(new Error('Install Node.js to get npx'))
  expect(await call('skill_find', { query: 'WORKLOGS' })).toEqual({
    skills: [expect.objectContaining({ id: own.id })],
    catalogError: 'Install Node.js to get npx',
  })
  // catalog false keeps to Ramu's own skills; limit caps them and counts the rest.
  expect(await call('skill_find', { query: 'WORKLOGS', catalog: false })).toEqual({
    skills: [expect.objectContaining({ id: own.id })],
  })
  const all = (await call('skill_find', {})).skills
  expect(all.length).toBeGreaterThan(1)
  expect(await call('skill_find', { limit: 1 })).toEqual({ skills: [all[0]], more: all.length - 1 })
  expect((await call('skill_update', { id: own.id, content: 'New.', fromSource: true })).error).toContain(
    'one change per call',
  )
  expect((await call('skill_update', { id: own.id, fix: true, content: 'New.' })).error).toContain(
    'whole content and the reason',
  )

  // What the agent learned itself is saved without a question, and only through fix.
  db.exec(`INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES ('task','no-project','Release','current','idle',1);
    INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES ('session','task','codex','/tmp','idle',1)`)
  Object.assign((learning as unknown as { agents: object }).agents, {
    get: () => ({ taskId: 'task', title: 'Release' }),
  })
  const learned = {
    fix: true,
    name: 'release-app',
    description: 'Use when cutting a release of the app',
    content: '1. Build the app.\n2. Upload the bundle.',
    reason: 'The release went out this way.',
  }
  expect((await call('skill_update', { ...learned, fix: undefined })).error).toContain('name is only for')
  expect((await call('skill_update', { ...learned, name: undefined })).error).toContain('give a name')
  expect((await call('skill_update', { ...learned, description: 'Releases the app' })).error).toContain('Use when')
  expect((await call('skill_update', { content: 'New.' })).error).toContain('by id')
  expect(await call('skill_update', learned)).toMatchObject({ status: 'applied', name: 'release-app', revision: 1 })
  expect((await call('skill_find', { query: 'release-app', catalog: false })).skills[0]).toMatchObject({
    kind: 'learned',
  })
  expect(asked).toEqual([])

  answers = ['Cancel']
  expect(await call('skill_update', { id: own.id, content: 'New.' })).toEqual({ cancelled: true })
  // Only the changed lines are shown, as a diff below a one-line question.
  expect(asked.at(-1)).toBe('Change the skill worklog?')
  expect(details.at(-1)).toBe('**Instructions**\n\n```diff\n-Old.\n+New.\n```')
  expect(learning.skills().find((s) => s.id === own.id)!.content).toBe('Old.')

  answers = ['Save']
  expect(await call('skill_update', { id: own.id, content: 'New.', expectedRevision: 1 })).toMatchObject({
    id: own.id,
    revision: 2,
  })
  expect(learning.skills().find((s) => s.id === own.id)!.content).toBe('New.')
  expect((await call('skill_update', { id: own.id, content: 'Again.', expectedRevision: 1 })).error).toContain(
    'changed',
  )

  answers = ['Save as copy']
  const copy = await call('skill_update', { id: installed.id, content: 'Mine.' })
  expect(copy).toMatchObject({ copiedFrom: installed.id })
  expect(learning.skills().find((s) => s.id === copy.id)!.content).toBe('Mine.')
  expect(learning.skills().find((s) => s.id === installed.id)!.content).not.toBe('Mine.')

  expect(await call('skill_update', { id: installed.id, scope: 'repository' })).toEqual({
    error: 'No repository',
  })
  expect(await call('skill_update', { id: copy.id, scope: 'user' })).toEqual({ error: 'Unknown installed skill.' })

  // Turning a skill off keeps its text; removing takes it away.
  expect((await call('skill_remove', { id: copy.id, disable: true })).disabled).toBe(true)
  expect(learning.skills().find((s) => s.id === copy.id)).toMatchObject({ status: 'disabled', content: 'Mine.' })
  answers = ['Remove']
  expect(await call('skill_remove', { id: own.id })).toEqual({ removed: true })
})

it('reads the MCP tools a skill asks for from allowed-tools, ignoring built-in tools', async () => {
  const { skillMcpTools } = await import('../src/memory/skillFiles')
  const doc = (line: string) => `---\nname: x\ndescription: y\n${line}\n---\nBody`
  expect(skillMcpTools(doc('allowed-tools: Read, mcp__github__create_issue mcp__linear__list'))).toEqual([
    'mcp__github__create_issue',
    'mcp__linear__list',
  ])
  expect(skillMcpTools(doc('allowed-tools:\n  - Bash\n  - mcp__a__b\n  - mcp__a__b'))).toEqual(['mcp__a__b'])
  expect(skillMcpTools(doc('description2: none'))).toEqual([])
  expect(skillMcpTools('no frontmatter')).toEqual([])
})

it('copies every file with its scripts, preserves provider scope and exports an editable independent snapshot', async () => {
  {
    const installed = service.confirm((await stage()).id)
    learning.setProviders(installed.id, ['codex'])
    const copy = service.fork(installed.id)
    expect(copy).toMatchObject({ revision: 1, providers: ['codex'], pinned: true })
    expect(copy.installation).toBeUndefined()
    expect(copy.bundle?.files['references/check.md']).toBe(Buffer.from('original reference').toString('base64'))
    expect(!!copy.bundle?.files['scripts/run.py']).toBe(true)
    expect(copy.bundle?.files).not.toBe(installed.installation!.files)
    const edited = service.edit(copy.id, { content: 'My instructions: read references/check.md.' }, 1)
    expect(edited.bundle).toEqual(copy.bundle)
    const dir = learning.exportDir(null, 'codex', root)!
    const folder = join(dir, 'skills', 'ramu-fixture-copy')
    const markdown = readFileSync(join(folder, 'SKILL.md'), 'utf8')
    expect(markdown).toContain('name: ramu-fixture-copy')
    expect(markdown).toContain('allowed-tools: Read')
    expect(markdown).toContain('My instructions: read references/check.md.')
    expect(readFileSync(join(folder, 'references/check.md'), 'utf8')).toBe('original reference')
    expect(existsSync(join(folder, 'scripts/run.py'))).toBe(true)
    expect(existsSync(join(learning.exportDir(null, 'claude-code', root)!, 'skills/ramu-fixture-copy'))).toBe(false)

    writeFileSync(join(source, 'references/check.md'), 'updated source')
    service.confirm((await service.update(installed.id)).id)
    service.remove(installed.id)
    expect(readFileSync(join(folder, 'references/check.md'), 'utf8')).toBe('original reference')
    const again = service.fork(copy.id)
    expect(again.bundle).toEqual(copy.bundle)
    expect(again.providers).toEqual(['codex'])
    service.remove(copy.id)
    await settled()
    expect(existsSync(folder)).toBe(false)

    // Force a fresh provider export from persisted records, rather than reusing files left by the first service.
    rmSync(join(root, 'managed', 'export'), { recursive: true, force: true })
    const restored = new LearningService(
      db,
      ws,
      {} as AgentService,
      {} as MemoryService,
      join(root, 'managed'),
      () => {},
    )
    const restoredFolder = join(restored.exportDir(null, 'codex', root)!, 'skills', `ramu-${again.name}`)
    expect(readFileSync(join(restoredFolder, 'references/check.md'), 'utf8')).toBe('original reference')
    expect(readFileSync(join(restoredFolder, 'SKILL.md'), 'utf8')).toContain('My instructions:')
    service.remove(again.id)
    writeFileSync(join(source, 'references/check.md'), 'original reference')
  }
})

it('keeps a maximum-length installed name and its copy in distinct bounded provider folders', async () => {
  const name = 'a'.repeat(64)
  writeFileSync(join(source, 'SKILL.md'), `---\nname: ${name}\ndescription: Long name\n---\nRead references/check.md.`)
  const installed = service.confirm((await stage()).id)
  const copy = service.fork(installed.id)
  const dir = join(learning.exportDir(null, 'codex', root)!, 'skills')
  const names = readdirSync(dir)
  expect(names).toHaveLength(2)
  expect(new Set(names).size).toBe(2)
  for (const folder of names) {
    expect(folder.length).toBeLessThanOrEqual(64)
    expect(readFileSync(join(dir, folder, 'SKILL.md'), 'utf8')).toContain(`name: ${folder}`)
    expect(readFileSync(join(dir, folder, 'references/check.md'), 'utf8')).toBe('original reference')
  }
  service.remove(installed.id)
  await settled()
  expect(readdirSync(dir)).toHaveLength(1)
  expect(learning.skills()[0]!.id).toBe(copy.id)
})

it('reviews source updates against the copied revision and preserves user edits and provider scope', async () => {
  const original = service.confirm((await stage()).id)
  learning.setProviders(original.id, ['codex'])
  const copy = service.fork(original.id)
  service.edit(copy.id, { content: 'My custom instructions.' }, copy.revision)
  writeFileSync(
    join(source, 'SKILL.md'),
    '---\nname: fixture\ndescription: Updated description\nallowed-tools: Read\n---\nUpdated source instructions.\n',
  )
  writeFileSync(join(source, 'references/check.md'), 'updated reference')
  const updated = service.confirm((await service.update(original.id)).id)
  const preview = service.copyUpdate(copy.id)
  expect(preview.content).toMatchObject({
    conflict: true,
    local: 'My custom instructions.',
    source: 'Updated source instructions.',
    proposed: 'My custom instructions.',
  })
  expect(preview.description).toMatchObject({ conflict: false, proposed: 'Updated description' })
  expect(preview.files).toContainEqual({ path: 'references/check.md', change: 'changed', conflict: false })
  expect(preview.files.some((file) => file.path === 'scripts/run.py')).toBe(false)
  const result = service.applyCopyUpdate(copy.id, preview.revision, preview.sourceRevision, {
    description: preview.description.proposed,
    content: 'My custom instructions. Updated source instructions.',
    files: {},
  })
  expect(result).toMatchObject({
    name: 'fixture-copy',
    providers: ['codex'],
    revision: 3,
    copiedFrom: { id: original.id, revision: updated.revision },
  })
  const folder = join(learning.exportDir(null, 'codex', root)!, 'skills/ramu-fixture-copy')
  expect(readFileSync(join(folder, 'references/check.md'), 'utf8')).toBe('updated reference')
  expect(readFileSync(join(folder, 'SKILL.md'), 'utf8')).toContain(
    'My custom instructions. Updated source instructions.',
  )
  expect(learning.history(copy.id).find((skill) => skill.revision === 1)?.content).toBe(original.content.trim())
  const next = service.copyUpdate(copy.id)
  expect(next.content.conflict).toBe(false)
  expect(next.content.proposed).toBe(result.content)
})

it('refuses applying a reviewed update after either revision changes or the source disappears', async () => {
  const original = service.confirm((await stage()).id)
  const copy = service.fork(original.id)
  const preview = service.copyUpdate(copy.id)
  const choices = { description: copy.description, content: copy.content, files: {} }
  service.edit(copy.id, { content: 'A concurrent edit.' }, copy.revision)
  expect(() => service.applyCopyUpdate(copy.id, preview.revision, preview.sourceRevision, choices)).toThrow(
    'changed during review',
  )
  const fresh = service.copyUpdate(copy.id)
  learning.control(original.id, 'pin')
  expect(() => service.applyCopyUpdate(copy.id, fresh.revision, fresh.sourceRevision, choices)).toThrow(
    'changed during review',
  )
  service.remove(original.id)
  expect(() => service.copyUpdate(copy.id)).toThrow('removed')
  expect(service.edit(copy.id, { content: 'Still independently editable.' }, fresh.revision).content).toBe(
    'Still independently editable.',
  )
})

it.each(['copy', 'source'] as const)(
  'requires an explicit %s choice for files changed in both versions',
  async (choice) => {
    const original = service.confirm((await stage()).id)
    const copy = service.fork(original.id)
    learning.write({
      ...copy,
      revision: 2,
      bundle: {
        ...copy.bundle!,
        files: { ...copy.bundle!.files, 'references/check.md': Buffer.from('local reference').toString('base64') },
      },
    })
    writeFileSync(join(source, 'references/check.md'), 'source reference')
    service.confirm((await service.update(original.id)).id)
    const preview = service.copyUpdate(copy.id)
    expect(preview.files).toContainEqual({ path: 'references/check.md', change: 'changed', conflict: true })
    const changes = { description: copy.description, content: copy.content, files: {} }
    expect(() => service.applyCopyUpdate(copy.id, preview.revision, preview.sourceRevision, changes)).toThrow(
      'each conflicting file',
    )
    const result = service.applyCopyUpdate(copy.id, preview.revision, preview.sourceRevision, {
      ...changes,
      files: { 'references/check.md': choice },
    })
    expect(Buffer.from(result.bundle!.files['references/check.md']!, 'base64').toString()).toBe(
      choice === 'copy' ? 'local reference' : 'source reference',
    )
  },
)

it('does not infer provenance for old authored skills or follow a source across scopes', async () => {
  const authored = service.create({ name: 'old-copy', description: 'Old', content: 'Old copy', projectId: null })
  expect(() => service.copyUpdate(authored.id)).toThrow('no recorded source revision')
  const original = service.confirm((await stage()).id)
  const copy = service.fork(original.id)
  service.move(original.id, ws.createProject('Other scope').id)
  expect(() => service.copyUpdate(copy.id)).toThrow('another scope')
})

it('reviews added and removed approved files and reconciles the exported copy', async () => {
  const original = service.confirm((await stage()).id)
  const copy = service.fork(original.id)
  rmSync(join(source, 'references/check.md'))
  writeFileSync(join(source, 'references/new.md'), 'new approved reference')
  service.confirm((await service.update(original.id)).id)
  const preview = service.copyUpdate(copy.id)
  expect(preview.files).toEqual(
    expect.arrayContaining([
      { path: 'references/check.md', change: 'removed', conflict: false },
      { path: 'references/new.md', change: 'added', conflict: false },
    ]),
  )
  service.applyCopyUpdate(copy.id, preview.revision, preview.sourceRevision, {
    description: preview.description.proposed,
    content: preview.content.proposed,
    files: {},
  })
  const folder = join(learning.exportDir(null, 'codex', root)!, 'skills/ramu-fixture-copy')
  expect(existsSync(join(folder, 'references/check.md'))).toBe(false)
  expect(readFileSync(join(folder, 'references/new.md'), 'utf8')).toBe('new approved reference')
})

it('bounds complete file-version previews and reports binary versions without interpreting them as text', async () => {
  for (let i = 0; i < 14; i++) writeFileSync(join(source, `references/text-${i}.md`), `base${'x'.repeat(6000)}`)
  writeFileSync(join(source, 'references/binary.dat'), Buffer.from([0, 255, 1]))
  const original = service.confirm((await stage()).id)
  const copy = service.fork(original.id)
  for (let i = 0; i < 14; i++) writeFileSync(join(source, `references/text-${i}.md`), `new ${'y'.repeat(6000)}`)
  writeFileSync(join(source, 'references/binary.dat'), Buffer.from([0, 255, 2, 3]))
  service.confirm((await service.update(original.id)).id)
  const preview = service.copyUpdate(copy.id)
  expect(preview.fileVersions['references/binary.dat']).toEqual({
    before: { bytes: 3 },
    local: { bytes: 3 },
    source: { bytes: 4 },
  })
  const versions = Object.values(preview.fileVersions).flatMap((entry) => Object.values(entry))
  const texts = versions.flatMap((entry) => (entry?.text === undefined ? [] : [entry.text]))
  expect(texts.length).toBeGreaterThan(0)
  expect(texts.every((text) => text.length === 6004)).toBe(true)
  expect(texts.reduce((total, text) => total + Buffer.byteLength(text), 0)).toBeLessThanOrEqual(64 * 1024)
  expect(versions.some((entry) => entry?.bytes === 6004 && entry.text === undefined)).toBe(true)
})

it('refuses oversized source instructions without truncating or changing the copy', async () => {
  const original = service.confirm((await stage()).id)
  const copy = service.fork(original.id)
  writeFileSync(join(source, 'SKILL.md'), `---\nname: fixture\ndescription: Updated\n---\n${'x'.repeat(24001)}`)
  service.confirm((await service.update(original.id)).id)
  expect(() => service.copyUpdate(copy.id)).toThrow('instruction limit')
  expect(learning.skills().find((skill) => skill.id === copy.id)).toEqual(copy)
})

it('installs a skill running as its SKILL.md asks, keeps the person’s choice on update, and exports the file as it came', async () => {
  writeFileSync(
    join(source, 'SKILL.md'),
    '---\nname: fixture\ndescription: A reusable test skill\nmodel: gpt-5.5\neffort: high\nread-only: true\n---\nReview it.\n',
  )
  const installed = service.confirm((await stage()).id)
  expect(installed).toMatchObject({ model: 'gpt-5.5', effort: 'high', readOnly: true })
  // Providers read their own `model` key, so the export is the SKILL.md as installed, with nothing of Ramu's added.
  const exported = readFileSync(
    join(learning.exportDir(null, 'claude-code', root)!, 'skills/ramu-fixture/SKILL.md'),
    'utf8',
  )
  expect(exported).toContain('model: gpt-5.5')
  expect(exported).not.toContain('readOnly')
  expect(learning.catalog(null)[0]).toMatchObject({ model: 'gpt-5.5', effort: 'high', readOnly: true })
  learning.setHelper(installed.id, { effort: 'low' })
  service.confirm((await service.update(installed.id)).id)
  const updated = learning.skills().find((skill) => skill.id === installed.id)!
  expect(updated.effort).toBe('low')
  expect(updated.model).toBeUndefined()
  expect(updated.readOnly).toBeUndefined()
  // A copy runs the same way.
  expect(service.fork(installed.id)).toMatchObject({ effort: 'low' })
})

it('lets skill_create and skill_update set how a skill runs as a helper, checked against this host’s models', async () => {
  type Handler = (args: Record<string, unknown>, extra: { signal?: AbortSignal }) => Promise<any>
  const tools: Record<string, { handler: Handler; schema: Record<string, z.ZodType> }> = {}
  let answers: string[] = []
  const details: (string | undefined)[] = []
  vi.spyOn(ws, 'projectIdOf').mockReturnValue('no-project')
  const agents = {
    get: () => ({ taskId: 'task', cwd: root }),
    catalog: async () => [
      {
        provider: 'codex',
        models: [{ provider: 'codex', id: 'gpt-5.5', name: 'GPT-5.5', efforts: ['low', 'high'], isDefault: true }],
      },
    ],
    askQuestion: async (_session: string, input: { questions: { detail?: string }[] }) => {
      details.push(input.questions[0]!.detail)
      return { answers: { choice: answers.shift() } }
    },
  } as unknown as AgentService
  service.register(
    {
      registerTool: (name: string, def: { inputSchema: Record<string, z.ZodType> }, handler: Handler) =>
        (tools[name] = { handler, schema: def.inputSchema }),
    } as never,
    agents,
    'session',
  )
  const call = async (tool: string, args: Record<string, unknown>) => {
    const reply = await tools[tool]!.handler(z.object(tools[tool]!.schema).parse(args), {})
    return reply.isError ? { error: reply.content[0].text as string } : JSON.parse(reply.content[0].text)
  }
  const input = {
    name: 'reviewer',
    description: 'Use when a change needs review',
    content: 'Read every line.',
    scope: 'user',
  }
  // The schema bounds what an agent can pass.
  expect(z.object(tools.skill_create!.schema).safeParse({ ...input, effort: 'turbo' }).success).toBe(false)
  expect(z.object(tools.skill_create!.schema).safeParse({ ...input, model: 'x'.repeat(121) }).success).toBe(false)
  expect((await call('skill_create', { ...input, model: 'gemini-3' })).error).toContain('Name a model from: gpt-5.5')
  expect((await call('skill_create', { ...input, model: 'gpt-5.5', effort: 'max' })).error).toContain('takes low, high')

  answers = ['Add']
  const made = await call('skill_create', { ...input, model: 'GPT-5.5', effort: 'high', readOnly: true })
  expect(made).toMatchObject({ model: 'gpt-5.5', effort: 'high', readOnly: true })
  expect(details.at(-1)).toContain('**Runs as a helper on:** gpt-5.5, high effort, read-only')

  // Changing only how it runs as a helper changes the skill itself, after approval.
  answers = ['Save']
  expect(await call('skill_update', { id: made.id, model: 'inherit', readOnly: false })).toMatchObject({
    id: made.id,
    effort: 'high',
  })
  const saved = learning.skills().find((skill) => skill.id === made.id)!
  expect(saved).toMatchObject({ effort: 'high', revision: 2 })
  expect(saved.model).toBeUndefined()
  expect(saved.readOnly).toBeUndefined()
  // It still comes with new text, but not with a fix or an update from source.
  answers = ['Save']
  expect(await call('skill_update', { id: made.id, content: 'Read twice.', readOnly: true })).toMatchObject({
    readOnly: true,
    revision: 3,
  })
  expect((await call('skill_update', { id: made.id, fromSource: true, effort: 'low' })).error).toContain(
    'one change per call',
  )
  expect((await call('skill_update', { id: made.id, description: 'Reviews a change.' })).error).toContain('Use when')
})
