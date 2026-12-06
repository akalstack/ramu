import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasWork, landOnMain, removeDelivered, type LandInput } from '../src/background/delivery'
import { git } from '../src/workspace/git'

let dir: string, origin: string, root: string, tree: string

const commit = async (cwd: string, file: string, text: string, message = file) => {
  writeFileSync(join(cwd, file), text)
  await git(cwd, ['add', '-A'])
  await git(cwd, ['commit', '-q', '-m', message])
}
const land = (over: Partial<LandInput> = {}) =>
  landOnMain({
    cwd: tree,
    root,
    message: 'Add the booking page',
    push: true,
    checks: [],
    run: async () => ({ ok: true, output: '' }),
    ...over,
  })
const rev = async (cwd: string, ref: string) => (await git(cwd, ['rev-parse', ref])).trim()

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-delivery-'))
  origin = join(dir, 'origin.git')
  root = join(dir, 'shop')
  tree = join(dir, 'tree')
  await git(dir, ['init', '-q', '--bare', '-b', 'main', origin])
  await git(dir, ['clone', '-q', origin, root])
  for (const [key, value] of [
    ['user.email', 'ana@example.com'],
    ['user.name', 'Ana'],
    ['commit.gpgsign', 'false'],
  ])
    await git(root, ['config', key!, value!])
  await git(root, ['checkout', '-q', '-b', 'main'])
  await commit(root, 'readme.md', 'hello\n')
  await git(root, ['push', '-q', '-u', 'origin', 'main'])
  await git(root, ['remote', 'set-head', 'origin', 'main'])
  await git(root, ['worktree', 'add', '-q', '-b', 'booking', tree])
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('landing a thread on main', () => {
  it('commits what is left, merges main in, fast-forwards main where it is checked out, and pushes', async () => {
    await commit(root, 'other.md', 'from another thread\n')
    writeFileSync(join(tree, 'booking.html'), '<h1>Book</h1>\n')
    expect(await hasWork(tree, root)).toBe(true)
    const result = await land()
    expect(result).toMatchObject({ kind: 'landed', branch: 'booking', defaultBranch: 'main', pushed: true })
    const oid = await rev(tree, 'HEAD')
    expect(await rev(root, 'main')).toBe(oid)
    expect(await rev(origin, 'main')).toBe(oid)
    expect(existsSync(join(root, 'booking.html'))).toBe(true)
    expect(await hasWork(tree, root)).toBe(false)
  })

  it('hands back a conflict with its files and leaves the branch as it was', async () => {
    await commit(root, 'readme.md', 'main says\n')
    await commit(tree, 'readme.md', 'branch says\n')
    const before = await rev(tree, 'HEAD')
    const result = await land()
    expect(result).toEqual({ kind: 'conflict', branch: 'booking', defaultBranch: 'main', files: ['readme.md'] })
    expect(await rev(tree, 'HEAD')).toBe(before)
    expect((await git(tree, ['status', '--porcelain'])).trim()).toBe('')
  })

  it('does not move main when a check fails', async () => {
    const main = await rev(root, 'main')
    await commit(tree, 'booking.html', 'x\n')
    const result = await land({ checks: ['npm test'], run: async () => ({ ok: false, output: '1 failing' }) })
    expect(result).toEqual({ kind: 'checks', command: 'npm test', output: '1 failing' })
    expect(await rev(root, 'main')).toBe(main)
  })

  it('takes in a push made to the Git host meanwhile before pushing', async () => {
    const other = join(dir, 'other')
    await git(dir, ['clone', '-q', origin, other])
    await git(other, ['config', 'user.email', 'bo@example.com'])
    await git(other, ['config', 'user.name', 'Bo'])
    await commit(other, 'remote.md', 'pushed elsewhere\n')
    await git(other, ['push', '-q', 'origin', 'main'])
    await commit(tree, 'booking.html', 'x\n')
    expect(await land()).toMatchObject({ kind: 'landed', pushed: true })
    expect(existsSync(join(root, 'remote.md'))).toBe(true)
  })

  it('reports nothing to deliver for a branch main already has', async () => {
    expect(await land()).toEqual({ kind: 'nothing' })
  })

  it('removes the delivered worktree and its branch once main has it', async () => {
    await commit(tree, 'booking.html', 'x\n')
    await land({ push: false })
    await removeDelivered(root, tree, 'booking')
    expect(existsSync(tree)).toBe(false)
    expect((await git(root, ['branch', '--list', 'booking'])).trim()).toBe('')
  })
})
