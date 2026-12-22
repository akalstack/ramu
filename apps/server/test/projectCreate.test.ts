import { mkdtempSync, readdirSync } from 'node:fs'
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

it('creates an empty project folder with a Git repository and a first commit', async () => {
  const path = await createProjectFolder({ parent, name: 'shop' }, { create })
  expect(readdirSync(path)).toEqual(['.git'])
  expect(await git(path, ['status', '--porcelain'])).toBe('')
  expect(await git(path, ['log', '--format=%s'])).toContain('Start shop')
})

it('refuses a name that is not a folder name', async () => {
  await expect(createProjectFolder({ parent, name: '../x' }, { create })).rejects.toThrow(/folder name/)
})

it('reads commands from a ramu.json stack for later threads', () => {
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

it('still reads a stack an older release chose, and tells a project without one nothing', () => {
  expect(projectFactsText({ stack: { id: 'nextjs', dev: 'npm run dev' } })).toContain(
    'Stack: Next.js\nRun it: npm run dev',
  )
  expect(projectFactsText({})).toBeUndefined()
})
