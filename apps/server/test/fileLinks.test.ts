import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOST_FILES_REPO, localFileLink } from '@ramu/shared/workspace/fileLinks'
import { resolveFileLink, resolveFileLinks, withheldPath } from '../src/workspace/fileLinks'
import { registerFileHandlers } from '../src/ipc/handlers/files'
import type { HandlerContext } from '../src/ipc/types'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { NO_PROJECT } from '@ramu/shared/types'

const home = vi.hoisted(() => ({ dir: '' }))
vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>()
  return { ...os, homedir: () => home.dir || os.homedir() }
})

let root: string, ws: Workspace, taskId: string
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'ramu-links-'))
  ws = new Workspace(openDb(':memory:'), join(root, 'worktrees'))
  taskId = (await ws.createTask({ projectId: NO_PROJECT, title: 'File links', mode: 'current' })).id
  const cwd = ws.agentScope(taskId).cwd
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'src', 'example file.ts'), 'export const answer = 42')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A thread whose folder is still among Ramu's own data, where other threads' links may not reach. */
async function legacyThread() {
  const other = await ws.createTask({ projectId: NO_PROJECT, title: 'Other', mode: 'current' })
  mkdirSync(join(root, 'chats', other.id), { recursive: true })
  return other
}

describe('local file links', () => {
  it('opens relative and absolute encoded paths with line and column references', async () => {
    expect(await resolveFileLink(ws, taskId, 'src/example%20file.ts#L12C3')).toEqual({
      repoId: 'general',
      path: 'src/example file.ts',
      line: 12,
      column: 3,
    })
    const cwd = ws.agentScope(taskId).cwd
    expect(await resolveFileLink(ws, taskId, `file://${cwd}/src/example%20file.ts:5:2`)).toEqual({
      repoId: 'general',
      path: 'src/example file.ts',
      line: 5,
      column: 2,
    })
    expect(localFileLink('notes.md#L8-L12')).toEqual({ path: 'notes.md', line: 8, column: 1 })
    expect(localFileLink('file:///C:/workspace/notes.md#L2')).toEqual({
      path: 'C:/workspace/notes.md',
      line: 2,
      column: 1,
    })
    expect(localFileLink('README.md:12')).toEqual({ path: 'README.md', line: 12, column: 1 })
    expect(localFileLink('README:12:3')).toEqual({ path: 'README', line: 12, column: 3 })
    expect(localFileLink('notes.md#details')).toEqual({ path: 'notes.md' })
  })
  it('finds a path written from inside the project, but only when one file matches', async () => {
    const cwd = ws.agentScope(taskId).cwd
    mkdirSync(join(cwd, 'apps', 'mobile'), { recursive: true })
    writeFileSync(join(cwd, 'apps', 'mobile', 'README.md'), '# Mobile')
    expect(await resolveFileLink(ws, taskId, 'mobile/README.md:3')).toEqual({
      repoId: 'general',
      path: 'apps/mobile/README.md',
      line: 3,
      column: 1,
    })
    expect(await resolveFileLink(ws, taskId, 'mobile/', { folders: true })).toMatchObject({
      path: 'apps/mobile',
      kind: 'folder',
    })
    mkdirSync(join(cwd, 'docs', 'mobile'), { recursive: true })
    writeFileSync(join(cwd, 'docs', 'mobile', 'README.md'), '# Docs')
    expect(await resolveFileLink(ws, taskId, 'mobile/README.md')).toBeNull()
  })
  it('leaves external URLs and anchors out of file resolution', () => {
    for (const href of [
      'https://example.com/file.ts',
      'mailto:hello@example.com',
      'javascript:alert(1)',
      'javascript:123',
      '//example.com/file',
      '#heading',
      'file://remote/path',
      'invalid%zz.md',
    ])
      expect(localFileLink(href)).toBeNull()
  })
  it('resolves folders only when asked, so chat folder links can open the Explorer', async () => {
    expect(await resolveFileLink(ws, taskId, 'src')).toBeNull()
    expect(await resolveFileLink(ws, taskId, 'src/', { folders: true })).toEqual({
      repoId: 'general',
      path: 'src',
      kind: 'folder',
    })
    expect(await resolveFileLink(ws, taskId, 'src/example%20file.ts', { folders: true })).toMatchObject({
      path: 'src/example file.ts',
    })
  })
  it('opens a file outside the thread folders, but never in Ramu-managed or withheld folders', async () => {
    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'draft.md'), '# Draft')
    expect(await resolveFileLink(ws, taskId, `${join(outside, 'draft.md')}:4`)).toEqual({
      repoId: HOST_FILES_REPO,
      path: join(outside, 'draft.md').slice(1),
      line: 4,
      column: 1,
    })
    expect(await resolveFileLink(ws, taskId, join(outside, 'draft.md'), {}, [outside])).toBeNull()
    // A folder outside, such as a repository cloned elsewhere, resolves when folders are asked for.
    expect(await resolveFileLink(ws, taskId, outside, { folders: true })).toEqual({
      repoId: HOST_FILES_REPO,
      path: outside.slice(1),
      kind: 'folder',
    })
    expect(await resolveFileLink(ws, taskId, outside)).toBeNull()
    expect(await resolveFileLink(ws, taskId, outside, { folders: true }, [outside])).toBeNull()
    expect(withheldPath(join(outside, 'new.md'), [outside])).toBe(true)
    expect(withheldPath(join(outside, 'draft.md'), [join(root, 'elsewhere')])).toBe(false)
  })
  it('opens a path written from the home folder, as agents and shells write it', async () => {
    home.dir = join(root, 'home')
    mkdirSync(join(home.dir, '.tool'), { recursive: true })
    writeFileSync(join(home.dir, '.tool', 'settings.json.bak-old'), '{}')
    expect(await resolveFileLink(ws, taskId, '~/.tool/settings.json.bak-old')).toEqual({
      repoId: HOST_FILES_REPO,
      path: join(home.dir, '.tool', 'settings.json.bak-old').slice(1),
      line: undefined,
      column: undefined,
    })
    expect(await resolveFileLink(ws, taskId, '~/.tool/missing.json')).toBeNull()
    home.dir = ''
  })
  it('rejects missing files, folders, traversal, and links into another thread', async () => {
    const cwd = ws.agentScope(taskId).cwd
    const other = await legacyThread()
    const privatePath = join(ws.agentScope(other.id).cwd, 'private.txt')
    writeFileSync(privatePath, 'Another thread')
    symlinkSync(privatePath, join(cwd, 'linked.txt'))
    for (const href of ['missing.txt', 'src', privatePath, 'linked.txt', '../outside.txt'])
      expect(await resolveFileLink(ws, taskId, href)).toBeNull()
  })
  it('checks a message’s paths together, listing every place an ambiguous one names', async () => {
    const cwd = ws.agentScope(taskId).cwd
    for (const folder of ['apps/mobile', 'docs/mobile']) {
      mkdirSync(join(cwd, folder), { recursive: true })
      writeFileSync(join(cwd, folder, 'README.md'), '# Readme')
    }
    const other = await legacyThread()
    const privatePath = join(ws.agentScope(other.id).cwd, 'private.txt')
    writeFileSync(privatePath, 'Another thread')
    const [found, ambiguous, missing, foreign, elsewhere] = await resolveFileLinks(ws, taskId, [
      'src/example%20file.ts:3',
      'mobile/README.md',
      'apps/server/src/telemetry/AnalyticsService.ts',
      privatePath,
      'Thread files/src/example file.ts',
    ])
    expect(found).toEqual([{ repoId: 'general', path: 'src/example file.ts', line: 3, column: 1 }])
    expect(ambiguous!.map((match) => match.path).sort()).toEqual(['apps/mobile/README.md', 'docs/mobile/README.md'])
    expect(missing).toEqual([])
    expect(foreign).toEqual([])
    // A composer mention names the repository first.
    expect(elsewhere).toMatchObject([{ repoId: 'general', path: 'src/example file.ts' }])
    // The single resolve still refuses to guess between them.
    expect(await resolveFileLink(ws, taskId, 'mobile/README.md')).toBeNull()
  })
  it('bounds the batch check and names each match’s repository', async () => {
    const context = { workspace: ws, host: { userData: join(root, 'data') } } as unknown as HandlerContext
    const method = registerFileHandlers(context)['files.resolveLinks']!
    expect(method.args.safeParse([taskId, ['a.ts']]).success).toBe(true)
    expect(method.args.safeParse([taskId, []]).success).toBe(false)
    expect(method.args.safeParse([taskId, Array.from({ length: 101 }, (_, index) => `f${index}.ts`)]).success).toBe(
      false,
    )
    expect(method.args.safeParse([taskId, ['x'.repeat(8193)]]).success).toBe(false)
    expect(method.args.safeParse([taskId, ['a.ts'], { folders: true, extra: 1 }]).success).toBe(false)
    expect(await method.run(taskId, ['src/example file.ts', 'missing.ts'])).toEqual([
      [
        {
          repoId: 'general',
          repoName: 'Thread files',
          path: 'src/example file.ts',
          line: undefined,
          column: undefined,
        },
      ],
      [],
    ])
  })
})
