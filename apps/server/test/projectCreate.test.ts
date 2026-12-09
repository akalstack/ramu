import { existsSync, mkdtempSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { git } from '../src/workspace/git'
import { createProjectFolder, projectFactsText } from '../src/workspace/projectCreate'

let parent: string
const create = async (at: string, name: string) => {
  const path = join(at, name)
  await mkdir(path)
  return path
}
beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), 'ramu-create-'))
})

it('creates an empty project folder and initializes Git for agent-led scaffolding', async () => {
  const folder = await createProjectFolder({ parent, name: 'shop' }, { create })
  expect(folder).toMatchObject({ stack: null, stackName: null, ran: [] })
  expect(existsSync(join(folder.path, 'package.json'))).toBe(false)
  expect(existsSync(join(folder.path, 'ramu.json'))).toBe(false)
  expect(await git(folder.path, ['status', '--porcelain'])).toBe('')
  expect(await git(folder.path, ['log', '--format=%s'])).toContain('Start shop')
})

it('refuses a name that is not a folder name', async () => {
  await expect(createProjectFolder({ parent, name: '../x' }, { create })).rejects.toThrow(/folder name/)
})

it('reads commands from an agent-written ramu.json stack for later threads', () => {
  expect(
    projectFactsText({
      stack: {
        name: 'SvelteKit',
        dev: 'pnpm dev',
        build: 'pnpm build',
        test: 'pnpm test',
        quickCheck: 'pnpm check',
      },
    }),
  ).toContain('Quick check: pnpm check')
})

it('guides the first thread in an empty project to look up the latest stable setup', () => {
  const guide = projectFactsText({})
  expect(guide).toContain('latest stable release')
  expect(guide).toContain('official setup instructions')
  expect(guide).toContain('quickCheck')
  expect(guide).toContain('For an existing project, follow its files and configuration instead.')
})
