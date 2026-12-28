import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, mkdirSync, writeFileSync, chmodSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { LearningService } from '../src/memory/learning'
import type { RepositoryReach } from '../src/workspace/agentRepositories'
import { ExternalSkills } from '../src/memory/externalSkills'
import { copySharedSkill, textSkillFiles, withSkillFiles } from '../src/memory/skillFiles'
import { skillFilesKey, supportingFiles } from '@ramu/shared/skillBundle'
import type { AgentService } from '../src/agent'
import type { MemoryService } from '../src/memory/memory'

let db: Db, root: string, learning: LearningService, service: ExternalSkills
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
  root = mkdtempSync(join(tmpdir(), 'ramu-skill-bundle-'))
  db = openDb(':memory:')
  const ws = new Workspace(db, join(root, 'worktrees'))
  learning = new LearningService(db, ws, {} as AgentService, {} as MemoryService, join(root, 'managed'), () => {})
  service = new ExternalSkills(learning, ws)
  service.reach = () => noRepository
  vi.spyOn(ws, 'projectIdOf').mockReturnValue('no-project')
})
afterEach(async () => {
  for (let turn = 0; turn < 10; turn++) await new Promise<void>((resolve) => setImmediate(resolve))
  db.close()
  rmSync(root, { recursive: true, force: true })
})

const script = '#!/bin/sh\necho released "$1"\n'
const skill = { name: 'release', description: 'Use when releasing', content: 'Run scripts/release.sh.' }

it('refuses files outside the skill folder, clashing, oversized or holding a credential', () => {
  const add = (path: string, content = 'x') =>
    withSkillFiles(undefined, skill, { set: textSkillFiles([{ path, content }]) })
  for (const path of ['../out.sh', '/etc/passwd', 'a/../../b', 'skill.md', '.env', 'a\\b', 'C:/x'])
    expect(() => add(path), path).toThrow('Unsafe')
  expect(() => add('big.txt', 'x'.repeat(16 * 1024 + 1))).toThrow('limited')
  expect(() => add('scripts/a.sh', 'export TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toThrow('credential')
  expect(() =>
    withSkillFiles(undefined, skill, {
      set: textSkillFiles([
        { path: 'scripts/A.sh', content: 'x' },
        { path: 'scripts/a.sh', content: 'y' },
      ]),
    }),
  ).toThrow('clash')
  expect(() =>
    withSkillFiles(undefined, skill, {
      set: textSkillFiles([
        { path: 'references', content: 'x' },
        { path: 'references/a.md', content: 'y' },
      ]),
    }),
  ).toThrow('clash')
})

it('writes a shown, approved script that every provider copy can run, and keeps it through edits', async () => {
  type Handler = (args: Record<string, unknown>, extra: { signal?: AbortSignal }) => Promise<any>
  const tools: Record<string, { handler: Handler; schema: Record<string, z.ZodType> }> = {}
  const details: string[] = []
  let answers: string[] = []
  service.register(
    {
      registerTool: (name: string, def: { inputSchema: Record<string, z.ZodType> }, handler: Handler) =>
        (tools[name] = { handler, schema: def.inputSchema }),
    } as never,
    {
      get: () => ({ taskId: 'task', cwd: root }),
      askQuestion: async (_id: string, input: { questions: { detail?: string }[] }) => {
        details.push(input.questions[0]!.detail ?? '')
        return { answers: { choice: answers.shift() } }
      },
    } as unknown as AgentService,
    'session',
  )
  const call = async (tool: string, args: Record<string, unknown>) => {
    const reply = await tools[tool]!.handler(z.object(tools[tool]!.schema).parse(args), {})
    return reply.isError ? { error: reply.content[0].text as string } : JSON.parse(reply.content[0].text)
  }
  answers = ['Add']
  const made = await call('skill_create', {
    ...skill,
    scope: 'user',
    files: [
      { path: 'scripts/release.sh', content: script },
      { path: 'references/notes.md', content: 'Notes' },
    ],
  })
  expect(details[0]).toContain('echo released')
  for (const provider of ['claude-code', 'codex', 'opencode', 'antigravity'] as const) {
    const dir = join(learning.exportDir(null, provider, root)!, 'skills', 'ramu-release')
    expect(readFileSync(join(dir, 'scripts/release.sh'), 'utf8')).toBe(script)
    if (process.platform !== 'win32') {
      expect(statSync(join(dir, 'scripts/release.sh')).mode & 0o111).not.toBe(0)
      expect(statSync(join(dir, 'references/notes.md')).mode & 0o111).toBe(0)
    }
  }
  const read = await call('skill_find', { id: made.id })
  expect(read.files).toEqual(['scripts/release.sh', 'references/notes.md'])
  expect(existsSync(join(read.folder, 'scripts/release.sh'))).toBe(true)

  answers = ['Save']
  await call('skill_update', {
    id: made.id,
    files: [{ path: 'scripts/release.sh', content: '#!/bin/sh\necho done\n' }],
    removeFiles: ['references/notes.md'],
  })
  expect(details[1]).toContain('+echo done')
  expect(details[1]).toContain('Removes `references/notes.md`')
  const saved = learning.skills()[0]!
  expect(Object.keys(saved.bundle!.files)).toEqual(['scripts/release.sh'])
  expect(existsSync(join(read.folder, 'scripts/release.sh'))).toBe(true)
  learning.folder(saved)
  expect(existsSync(join(read.folder, 'references/notes.md'))).toBe(false)

  const copy = service.fork(saved.id)
  expect(copy.bundle!.executable).toEqual(['scripts/release.sh'])
  expect(skillFilesKey(supportingFiles(copy.bundle))).toBe(skillFilesKey(supportingFiles(saved.bundle)))
})

it('keeps the executable bit of a skill copied from a person’s own folder', () => {
  const source = join(root, 'own')
  mkdirSync(join(source, 'bin'), { recursive: true })
  writeFileSync(join(source, 'SKILL.md'), '---\nname: own\ndescription: Own skill\n---\nRun bin/go.\n')
  writeFileSync(join(source, 'bin/go'), 'echo go')
  chmodSync(join(source, 'bin/go'), 0o755)
  const target = join(root, 'copy')
  copySharedSkill(source, target, 'ramu-own')
  if (process.platform !== 'win32') expect(statSync(join(target, 'bin/go')).mode & 0o111).not.toBe(0)
})
