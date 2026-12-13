import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { landBatch, previewBatch, removeMovedLanders, revertLanding, type BatchInput } from '../src/background/lander'
import { git } from '../src/workspace/git'

let dir: string, origin: string, root: string, workdir: string
let suites: string[], quick: number

const commit = async (cwd: string, file: string, text: string) => {
  mkdirSync(join(cwd, file, '..'), { recursive: true })
  writeFileSync(join(cwd, file), text)
  await git(cwd, ['add', '-A'])
  await git(cwd, ['commit', '-q', '-m', file])
}
const rev = async (cwd: string, ref: string) => (await git(cwd, ['rev-parse', ref])).trim()
/** A thread's worktree on its own branch from main, with one commit. */
const thread = async (name: string, file: string, text: string) => {
  const cwd = join(dir, name)
  await git(root, ['worktree', 'add', '-q', '-b', name, cwd, 'main'])
  if (file) await commit(cwd, file, text)
  return { id: name, cwd, message: `Add ${name}` }
}
const land = (branches: BatchInput['branches'], over: Partial<BatchInput> = {}) =>
  landBatch({
    root,
    workdir,
    branches,
    push: true,
    checks: ['pnpm check'],
    quickCheck: 'pnpm typecheck',
    run: async () => {
      quick++
      return { ok: true, output: '' }
    },
    // The suite fails whenever the candidate has a file named bad.txt.
    suite: async (cwd, oid) => {
      suites.push(oid)
      return existsSync(join(cwd, 'bad.txt'))
        ? { ok: false, command: 'pnpm check', output: `${'noise\n'.repeat(2000)}FAIL bad.txt is not allowed` }
        : { ok: true, command: '', output: '' }
    },
    ...over,
  })

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-lander-'))
  origin = join(dir, 'origin.git')
  root = join(dir, 'shop')
  workdir = join(dir, 'landers', 'shop')
  suites = []
  quick = 0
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
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('landing a batch', () => {
  it('merges every branch onto main, runs the full suite once, and pushes', async () => {
    const branches = [
      await thread('api', 'api.ts', 'api\n'),
      await thread('web', 'web.ts', 'web\n'),
      await thread('docs', 'docs.md', 'docs\n'),
    ]
    writeFileSync(join(branches[2]!.cwd, 'left.md'), 'left uncommitted\n')
    const results = await land(branches)
    expect(suites).toHaveLength(1)
    const main = await rev(root, 'main')
    expect(await rev(origin, 'main')).toBe(main)
    for (const branch of branches)
      expect(results.get(branch.id)).toMatchObject({ kind: 'landed', oid: main, pushed: true })
    expect(results.get('docs')).toMatchObject({ files: ['docs.md', 'left.md'] })
    for (const file of ['api.ts', 'web.ts', 'docs.md', 'left.md']) expect(existsSync(join(root, file))).toBe(true)
  })

  it('keeps the batch in line when the Git host cannot be reached to push, as after the network drops', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n')]
    const before = await rev(origin, 'main')
    const results = await land(branches, {
      // The network goes while the suite runs: the push that follows cannot connect.
      suite: async () => {
        await git(root, ['remote', 'set-url', '--push', 'origin', 'http://127.0.0.1:9/shop.git'])
        return { ok: true, command: '', output: '' }
      },
    })
    expect(results.get('api')).toMatchObject({ kind: 'wait', reason: expect.stringContaining('could not be reached') })
    expect(await rev(origin, 'main')).toBe(before)
  })

  it('bisects a failing batch, lands the others and hands back the branch at fault with the log’s end', async () => {
    const branches = [
      await thread('api', 'api.ts', 'api\n'),
      await thread('web', 'web.ts', 'web\n'),
      await thread('broken', 'bad.txt', 'oops\n'),
      await thread('docs', 'docs.md', 'docs\n'),
    ]
    const tries: [string[], boolean][] = []
    const results = await land(branches, { onAttempt: (ids, bisecting) => tries.push([ids, bisecting]) })
    const failed = results.get('broken')
    expect(failed).toMatchObject({ kind: 'checks', command: 'pnpm check' })
    expect(failed?.kind === 'checks' && failed.output).toMatch(/FAIL bad\.txt is not allowed$/)
    expect(failed?.kind === 'checks' && failed.output.length).toBeLessThanOrEqual(4001)
    for (const id of ['api', 'web', 'docs']) expect(results.get(id)).toMatchObject({ kind: 'landed' })
    expect(existsSync(join(root, 'bad.txt'))).toBe(false)
    for (const file of ['api.ts', 'web.ts', 'docs.md']) expect(existsSync(join(root, file))).toBe(true)
    // The whole batch, two bisect steps, then the rest without the broken branch: far fewer than a run per branch
    // after each rebase.
    expect(suites.length).toBeLessThanOrEqual(4)
    // Each part bisecting tried, then the rest without the broken branch, starts a try of its own on the cards.
    expect(tries.filter(([, bisecting]) => bisecting).every(([ids]) => ids[0] === 'api')).toBe(true)
    expect(tries.at(-1)).toEqual([['docs'], false])
  })

  it('bisects a batch whose tests failed by rerunning only the failing files, then lands the rest after one full run', async () => {
    const branches = [
      await thread('api', 'api.ts', 'api\n'),
      await thread('web', 'web.ts', 'web\n'),
      await thread('broken', 'bad.txt', 'oops\n'),
      await thread('docs', 'docs.md', 'docs\n'),
    ]
    const reruns: string[][] = []
    const results = await land(branches, {
      failingTests: {
        find: async (cwd, output) =>
          output.includes('FAIL') && existsSync(join(cwd, 'bad.txt'))
            ? [{ path: 'test/a.test.ts', runner: 'vitest' }]
            : null,
        run: async (cwd, files) => {
          reruns.push(files.map((file) => file.path))
          return existsSync(join(cwd, 'bad.txt'))
            ? { ok: false, command: 'pnpm exec vitest run test/a.test.ts', output: 'FAIL test/a.test.ts' }
            : { ok: true, command: '', output: '' }
        },
      },
    })
    expect(results.get('broken')).toMatchObject({
      kind: 'checks',
      command: 'pnpm exec vitest run test/a.test.ts',
      output: 'FAIL test/a.test.ts',
    })
    for (const id of ['api', 'web', 'docs']) expect(results.get(id)).toMatchObject({ kind: 'landed' })
    expect(existsSync(join(root, 'bad.txt'))).toBe(false)
    // The whole batch, then only the failing file for each bisect step, then one full run for the rest.
    expect(reruns).toEqual([['test/a.test.ts'], ['test/a.test.ts']])
    expect(suites).toHaveLength(2)
  })

  it('hands back a real conflict with its files and lands the rest', async () => {
    await commit(root, 'readme.md', 'main says\n')
    await git(root, ['push', '-q', 'origin', 'main'])
    const clash = await thread('clash', '', '')
    await git(clash.cwd, ['reset', '-q', '--hard', 'HEAD~1'])
    await commit(clash.cwd, 'readme.md', 'branch says\n')
    const fine = await thread('fine', 'fine.ts', 'fine\n')
    const results = await land([clash, fine])
    expect(results.get('clash')).toEqual({
      kind: 'conflict',
      branch: 'clash',
      defaultBranch: 'main',
      files: ['readme.md'],
    })
    expect(results.get('fine')).toMatchObject({ kind: 'landed' })
    expect(readFileSync(join(root, 'readme.md'), 'utf8')).toBe('main says\n')
  })

  it('keeps the batch in line, blaming no branch, when its suite could not be run at all', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n'), await thread('web', 'bad.txt', 'bad\n')]
    const reason =
      'GitHub has run none of CI’s jobs after 3 retries, so the batch waits in line and tries again shortly.'
    const results = await land(branches, {
      suite: async (_cwd, oid) => {
        suites.push(oid)
        return { ok: false, command: 'CI', output: '', wait: reason }
      },
    })
    expect(suites).toHaveLength(1)
    for (const id of ['api', 'web']) expect(results.get(id)).toEqual({ kind: 'wait', reason })
  })

  it('stops bisecting when a run in it could not be run, so no branch takes the host’s blame', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n'), await thread('web', 'bad.txt', 'bad\n')]
    const results = await land(branches, {
      suite: async (_cwd, oid) => {
        suites.push(oid)
        return suites.length === 1
          ? { ok: false, command: 'pnpm check', output: 'FAIL' }
          : { ok: false, command: 'CI', output: '', wait: 'no runners' }
      },
    })
    for (const id of ['api', 'web']) expect(results.get(id)).toEqual({ kind: 'wait', reason: 'no runners' })
  })

  it('passes the main it merged the batch onto to the suite, for the tests related to the change', async () => {
    const bases: string[] = []
    const before = await rev(root, 'main')
    await land([await thread('api', 'api.ts', 'api\n')], {
      suite: async (_cwd, _oid, _checks, base) => {
        bases.push(base)
        return { ok: true, command: '', output: '' }
      },
    })
    expect(bases).toEqual([before])
  })

  it('reruns only the quick check when main moved under a verified batch without touching its files', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n'), await thread('web', 'web.ts', 'web\n')]
    const other = join(dir, 'elsewhere')
    await git(dir, ['clone', '-q', origin, other])
    let moved = false
    const results = await land(branches, {
      suite: async (_cwd, oid) => {
        suites.push(oid)
        // Someone pushes an unrelated change while the suite runs.
        if (!moved) {
          moved = true
          writeFileSync(join(other, 'notes.md'), 'notes\n')
          await git(other, ['add', '-A'])
          await git(other, ['-c', 'user.name=Bo', '-c', 'user.email=bo@example.com', 'commit', '-q', '-m', 'notes'])
          await git(other, ['push', '-q', 'origin', 'HEAD:main'])
        }
        return { ok: true, command: '', output: '' }
      },
    })
    expect(suites).toHaveLength(1)
    expect(quick).toBe(1)
    for (const id of ['api', 'web']) expect(results.get(id)).toMatchObject({ kind: 'landed', pushed: true })
    expect(existsSync(join(root, 'notes.md'))).toBe(true)
  })

  it('runs the full suite again when the commits that moved main touch the batch’s files', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n')]
    const other = join(dir, 'elsewhere')
    await git(dir, ['clone', '-q', origin, other])
    let moved = false
    await land(branches, {
      suite: async (_cwd, oid) => {
        suites.push(oid)
        if (!moved) {
          moved = true
          writeFileSync(join(other, 'api.ts'), 'api\n')
          await git(other, ['add', '-A'])
          await git(other, ['-c', 'user.name=Bo', '-c', 'user.email=bo@example.com', 'commit', '-q', '-m', 'api'])
          await git(other, ['push', '-q', 'origin', 'HEAD:main'])
        }
        return { ok: true, command: '', output: '' }
      },
    })
    expect(suites).toHaveLength(2)
    expect(quick).toBe(0)
  })
})

describe('main here and on the Git host both moved on', () => {
  /** Main gets a commit here that was never pushed, and another one on the Git host from elsewhere. */
  const diverge = async (here: [string, string], there: [string, string]) => {
    await commit(root, ...here)
    const other = join(dir, 'elsewhere')
    await git(dir, ['clone', '-q', origin, other])
    writeFileSync(join(other, there[0]), there[1])
    await git(other, ['add', '-A'])
    await git(other, ['-c', 'user.name=Bo', '-c', 'user.email=bo@example.com', 'commit', '-q', '-m', there[0]])
    await git(other, ['push', '-q', 'origin', 'HEAD:main'])
    return { local: await rev(root, 'main'), remote: await rev(origin, 'main') }
  }

  it('joins both mains and lands the batch on top, keeping every side’s work', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n'), await thread('web', 'web.ts', 'web\n')]
    const { local, remote } = await diverge(['landed-here.md', 'here\n'], ['pushed-there.md', 'there\n'])
    const results = await land(branches)
    const main = await rev(root, 'main')
    for (const id of ['api', 'web']) expect(results.get(id)).toMatchObject({ kind: 'landed', oid: main, pushed: true })
    expect(await rev(origin, 'main')).toBe(main)
    for (const older of [local, remote])
      await expect(git(root, ['merge-base', '--is-ancestor', older, main])).resolves.toBeDefined()
    for (const file of ['landed-here.md', 'pushed-there.md', 'api.ts', 'web.ts'])
      expect(existsSync(join(root, file))).toBe(true)
    expect(suites).toHaveLength(1)
  })

  it('keeps the batch waiting with a message about main, not the branches, when the mains conflict', async () => {
    const branches = [await thread('api', 'api.ts', 'api\n'), await thread('web', 'web.ts', 'web\n')]
    const { local, remote } = await diverge(['readme.md', 'here says\n'], ['readme.md', 'there says\n'])
    const results = await land(branches)
    for (const id of ['api', 'web']) {
      const result = results.get(id)
      expect(result?.kind).toBe('wait')
      expect(result?.kind === 'wait' && result.reason).toMatch(/^main itself needs attention: .*readme\.md/)
    }
    expect(suites).toHaveLength(0)
    expect(await rev(root, 'main')).toBe(local)
    expect(await rev(origin, 'main')).toBe(remote)
    expect(readFileSync(join(root, 'readme.md'), 'utf8')).toBe('here says\n')
  })
})

describe('generated files and catalogs in a batch', () => {
  const catalog = (entries: string[]) => `export const id = {\n  'Hello': 'Halo',\n${entries.join('')}}\n`
  /** The generator lists every source file, as rpcResults.generated.ts does from the API's types. */
  const generate = (cwd: string) =>
    writeFileSync(
      join(cwd, 'gen.ts'),
      ['src/a.ts', 'src/b.ts']
        .filter((file) => existsSync(join(cwd, file)))
        .map((file) => `${file}: ${readFileSync(join(cwd, file), 'utf8')}`)
        .join(''),
    )
  const settle = { generated: [{ files: ['gen.ts'], run: 'pnpm gen' }], keyed: ['locales/*.ts'] }
  const run = async (cwd: string, command: string) => {
    if (command === 'pnpm gen') generate(cwd)
    return { ok: true, output: '' }
  }

  beforeEach(async () => {
    mkdirSync(join(root, 'src'))
    mkdirSync(join(root, 'locales'))
    writeFileSync(join(root, 'src/a.ts'), 'a\n')
    writeFileSync(join(root, 'locales/id.ts'), catalog([]))
    generate(root)
    await commit(root, 'readme.md', 'base\n')
    await git(root, ['push', '-q', 'origin', 'main'])
  })

  it('regenerates the generated file from both branches’ sources and keeps both catalogs’ keys', async () => {
    const one = await thread('one', '', '')
    writeFileSync(join(one.cwd, 'src/a.ts'), 'a changed\n')
    writeFileSync(join(one.cwd, 'locales/id.ts'), catalog(["  'One': 'Satu',\n"]))
    generate(one.cwd)
    const two = await thread('two', '', '')
    writeFileSync(join(two.cwd, 'src/b.ts'), 'b\n')
    writeFileSync(join(two.cwd, 'locales/id.ts'), catalog(["  'Two': 'Dua',\n"]))
    generate(two.cwd)
    const results = await land([one, two], { settle, run })
    expect(results.get('one')).toMatchObject({ kind: 'landed' })
    expect(results.get('two')).toMatchObject({ kind: 'landed' })
    const two2 = results.get('two')
    expect(two2?.kind === 'landed' && two2.settled.sort()).toEqual(['gen.ts', 'locales/id.ts'])
    expect(readFileSync(join(root, 'gen.ts'), 'utf8')).toBe('src/a.ts: a changed\nsrc/b.ts: b\n')
    const locale = readFileSync(join(root, 'locales/id.ts'), 'utf8')
    expect(locale).toContain("'One': 'Satu'")
    expect(locale).toContain("'Two': 'Dua'")
  })
})

describe('Ramu’s own translation catalogs', () => {
  it('merge by union in any merge, so parallel additions never stop on a conflict', async () => {
    // The repository's own attribute, so the test follows what is committed.
    const attributes = readFileSync(join(__dirname, '../../../.gitattributes'), 'utf8')
    const line = attributes.split('\n').find((entry) => entry.startsWith('packages/shared/src/locales/'))
    expect(line).toBe('packages/shared/src/locales/*.ts merge=union')
    writeFileSync(join(root, '.gitattributes'), `${line}\n`)
    const file = 'packages/shared/src/locales/id.ts'
    const catalog = (entries: string[]) => `export const indonesian = {\n  'Hello': 'Halo',\n${entries.join('')}}\n`
    await commit(root, file, catalog([]))
    const one = await thread('one', file, catalog(["  'Ready': 'Siap',\n"]))
    await commit(root, file, catalog(["  'Done': 'Selesai',\n"]))
    await git(one.cwd, ['merge', '-q', '--no-edit', 'main'])
    const merged = readFileSync(join(one.cwd, file), 'utf8')
    expect(merged).toContain("'Ready': 'Siap'")
    expect(merged).toContain("'Done': 'Selesai'")
    expect(merged).not.toContain('<<<<<<<')
  })

  it('keeps one entry when main and a branch both add a key, with main’s translation, and counts it', async () => {
    writeFileSync(join(root, '.gitattributes'), 'packages/shared/src/locales/*.ts merge=union\n')
    const file = 'packages/shared/src/locales/id.ts'
    const catalog = (entries: string[]) => `export const indonesian = {\n  'Hello': 'Halo',\n${entries.join('')}}\n`
    await commit(root, file, catalog([]))
    await git(root, ['push', '-q', 'origin', 'main'])
    const one = await thread('one', file, catalog(["  'Ready': 'Siap dari cabang',\n", "  'Same': 'Sama',\n"]))
    const two = await thread('two', 'two.ts', 'two\n')
    await commit(two.cwd, file, catalog(["  'Same': 'Sama',\n", "  'Later': 'Nanti',\n"]))
    await commit(root, file, catalog(["  'Done': 'Selesai',\n", "  'Ready': 'Siap',\n"]))
    await git(root, ['push', '-q', 'origin', 'main'])
    const results = await land([one, two], { settle: { generated: [], keyed: ['packages/shared/src/locales/*.ts'] } })
    expect(results.get('one')).toMatchObject({ kind: 'landed', keptMain: 1 })
    expect(results.get('two')).toMatchObject({ kind: 'landed', keptMain: 0 })
    const landed = readFileSync(join(root, file), 'utf8')
    expect(landed.match(/'Ready'/g)).toHaveLength(1)
    expect(landed).toContain("'Ready': 'Siap',")
    expect(landed.match(/'Same'/g)).toHaveLength(1)
    expect(landed).toContain("'Later': 'Nanti'")
    expect(landed).toContain("'Done': 'Selesai'")
  })
})

describe('moving the lander checkout', () => {
  it('removes the checkout left at the old place once the new one exists, and nothing else', async () => {
    const old = join(dir, 'home', 'landers', 'shop')
    mkdirSync(join(dir, 'home', 'landers'), { recursive: true })
    await git(root, ['worktree', 'add', '-q', '--detach', old, 'main'])
    const other = join(dir, 'home', 'landers', 'cafe')
    await git(root, ['worktree', 'add', '-q', '--detach', other, 'main'])
    const work = await thread('api', 'api.ts', 'api\n')

    await land([work])

    expect(existsSync(workdir)).toBe(true)
    expect(existsSync(old)).toBe(false)
    expect(existsSync(other)).toBe(true)
    expect(existsSync(work.cwd)).toBe(true)
  })

  it('keeps the current checkout', async () => {
    await git(root, ['worktree', 'add', '-q', '--detach', workdir, 'main'])
    await removeMovedLanders(root, workdir)
    expect(existsSync(workdir)).toBe(true)
  })
})

describe('the person stopping or reverting a landing', () => {
  it('stops a batch during its suite before main moves, leaving main and the thread’s branch as they were', async () => {
    const api = await thread('api', 'api.ts', 'api\n')
    const before = { main: await rev(root, 'main'), branch: await rev(api.cwd, 'HEAD') }
    const stop = new AbortController()
    const results = await land([api], {
      signal: stop.signal,
      suite: async () => {
        stop.abort()
        return { ok: false, command: 'pnpm check', output: 'killed' }
      },
    })
    expect(results.get('api')).toEqual({ kind: 'stopped' })
    expect(await rev(root, 'main')).toBe(before.main)
    expect(await rev(origin, 'main')).toBe(before.main)
    expect(await rev(api.cwd, 'HEAD')).toBe(before.branch)
  })

  it('notes a skip in the landing’s merge commit', async () => {
    const api = await thread('api', 'api.ts', 'api\n')
    await land([{ ...api, note: 'Landed without its checks: the person chose to skip them.' }])
    expect(await git(root, ['log', '-1', '--format=%B', 'main'])).toContain('Landed without its checks')
  })

  it('reverts one landing with a pushed revert commit and keeps the work that landed after it', async () => {
    const api = await thread('api', 'api.ts', 'api\n')
    const landed = (await land([api])).get('api')
    expect(landed).toMatchObject({ kind: 'landed' })
    const { from, to } = landed as { from: string; to: string }
    await land([await thread('web', 'web.ts', 'web\n')])
    const reverted = await revertLanding({ root, workdir, from, to, message: 'Revert “Add api”', push: true })
    expect(reverted).toMatchObject({ kind: 'reverted', branch: 'main', pushed: true })
    const main = await rev(root, 'main')
    expect(await rev(origin, 'main')).toBe(main)
    expect(existsSync(join(root, 'api.ts'))).toBe(false)
    expect(existsSync(join(root, 'web.ts'))).toBe(true)
    expect(await git(root, ['log', '-1', '--format=%s', 'main'])).toContain('Revert “Add api”')
    // Reverting again finds nothing left of it on main.
    expect(await revertLanding({ root, workdir, from, to, message: 'again', push: true })).toMatchObject({
      kind: 'blocked',
    })
  })

  it('does not revert over later work that changed the same lines', async () => {
    const api = await thread('api', 'readme.md', 'hello from api\n')
    const { from, to } = (await land([api])).get('api') as { from: string; to: string }
    await commit(root, 'readme.md', 'hello from a person\n')
    const before = await rev(root, 'main')
    const reverted = await revertLanding({ root, workdir, from, to, message: 'Revert', push: false })
    expect(reverted).toMatchObject({ kind: 'blocked' })
    expect(await rev(root, 'main')).toBe(before)
  })
})

describe('the pre-land review', () => {
  it('runs beside the suite, sends a blocking finding back to the branch that changed its file, and lands the rest', async () => {
    const api = await thread('api', 'api.ts', 'api\n')
    const web = await thread('web', 'web.ts', 'web\n')
    const order: string[] = []
    const reviewed: string[] = []
    const results = await land([api, web], {
      suite: async (_cwd, oid) => {
        order.push('suite')
        suites.push(oid)
        return { ok: true, command: '', output: '' }
      },
      review: async (base, oid) => {
        order.push('review')
        const files = (await git(root, ['diff', '--name-only', base, oid])).trim().split('\n')
        reviewed.push(files.join(','))
        return files.includes('web.ts')
          ? [{ severity: 'blocking', kind: 'security', file: 'web.ts', text: 'Secret in code' }]
          : [{ severity: 'note', kind: 'tests', file: 'api.ts', text: 'No test' }]
      },
    })
    // Started before the suite ran, so it adds no wait of its own.
    expect(order.slice(0, 2)).toEqual(['review', 'suite'])
    expect(reviewed).toEqual(['api.ts,web.ts', 'api.ts'])
    expect(results.get('web')).toMatchObject({ kind: 'checks', command: 'Pre-land review' })
    expect(results.get('web')?.kind === 'checks' && results.get('web')).toMatchObject({
      output: expect.stringContaining('web.ts: Secret in code'),
    })
    expect(results.get('api')).toMatchObject({ kind: 'landed' })
    expect(existsSync(join(root, 'api.ts'))).toBe(true)
    expect(existsSync(join(root, 'web.ts'))).toBe(false)
  })

  it('lands as usual when the review could not run', async () => {
    const api = await thread('api', 'api.ts', 'api\n')
    const results = await land([api], { review: async () => null })
    expect(results.get('api')).toMatchObject({ kind: 'landed' })
  })
})

describe('previewing a landing', () => {
  it('shows the combined change on current main, flags a conflict, and changes nothing', async () => {
    const api = await thread('api', 'api.ts', 'api\n')
    const clash = await thread('clash', 'readme.md', 'clash says\n')
    const web = await thread('web', 'web.ts', 'web\n')
    writeFileSync(join(web.cwd, 'draft.md'), 'not committed\n')
    await commit(root, 'readme.md', 'main moved\n')
    const before = {
      main: await rev(root, 'main'),
      heads: await Promise.all([api, clash, web].map((branch) => rev(branch.cwd, 'HEAD'))),
      worktrees: await git(root, ['worktree', 'list', '--porcelain']),
    }
    const preview = await previewBatch({
      root,
      workdir: join(dir, 'previews', 'shop'),
      branches: [api, clash, web].map((branch) => ({ ...branch, taskId: `task-${branch.id}` })),
    })
    expect(preview).toMatchObject({ defaultBranch: 'main', base: before.main, truncated: false })
    expect(preview!.files.map((file) => file.path).sort()).toEqual(['api.ts', 'web.ts'])
    expect(preview!.files.find((file) => file.path === 'api.ts')).toEqual({ path: 'api.ts', added: 1, removed: 0 })
    expect(preview!.diff).toContain('+api')
    expect(preview!.threads).toEqual([
      { taskId: 'task-api', title: 'Add api' },
      { taskId: 'task-clash', title: 'Add clash', conflict: ['readme.md'] },
      { taskId: 'task-web', title: 'Add web', uncommitted: true },
    ])
    expect(await rev(root, 'main')).toBe(before.main)
    expect(await Promise.all([api, clash, web].map((branch) => rev(branch.cwd, 'HEAD')))).toEqual(before.heads)
    expect(await git(root, ['worktree', 'list', '--porcelain'])).toBe(before.worktrees)
    expect(existsSync(join(dir, 'previews', 'shop'))).toBe(false)
  })
})
