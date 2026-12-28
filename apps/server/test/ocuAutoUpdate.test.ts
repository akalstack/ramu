import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OCU_VERSION, activeOcu, ocuExecutable, setActiveOcu, supportedOcu } from '../src/computer/ocu'
import { parseReleases, pickRelease as pick, type ToolReleases } from '../src/background/toolUpdates'
import { OcuUpdates, toolProblem, verifyRelease, type OcuTool } from '../src/computer/ocuUpdates'

const NEXT = '1.1.8'
const pickRelease = (found: ToolReleases) => pick(found, supportedOcu, OCU_VERSION)
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-ocu-auto-'))
  vi.stubEnv('RAMU_TOOLS_DIR', root)
  vi.stubEnv('RAMU_OCU_PATH', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function managed(version: string, integrity = `sha512-${version}`) {
  const modules = join(root, `ocu-${version}`, 'node_modules')
  mkdirSync(join(modules, '.bin'), { recursive: true })
  mkdirSync(join(modules, 'open-computer-use'), { recursive: true })
  writeFileSync(join(modules, 'open-computer-use/package.json'), JSON.stringify({ version }))
  writeFileSync(
    join(modules, '.package-lock.json'),
    JSON.stringify({ packages: { 'node_modules/open-computer-use': { version, integrity } } }),
  )
  writeFileSync(join(modules, '.bin/ocu'), `#!/bin/sh\necho ${version}\n`)
  chmodSync(join(modules, '.bin/ocu'), 0o755)
}

it('finds the installed copy once the person’s Node is on PATH, however early it was first looked for', () => {
  managed(OCU_VERSION)
  const bin = join(root, 'person', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'ramu-test-node'), `#!/bin/sh\necho ${OCU_VERSION}\n`)
  chmodSync(join(bin, 'ramu-test-node'), 0o755)
  // As npm installs it: a script for whatever Node is on PATH.
  writeFileSync(join(root, `ocu-${OCU_VERSION}`, 'node_modules/.bin/ocu'), '#!/usr/bin/env ramu-test-node\n')
  vi.stubEnv('PATH', '/usr/bin:/bin')
  expect(ocuExecutable()).toBeNull()
  vi.stubEnv('PATH', `${bin}:/usr/bin:/bin`)
  expect(ocuExecutable()).toContain(`ocu-${OCU_VERSION}`)
})

const has = (version: string) => existsSync(join(root, `ocu-${version}`))
const releases = (latest: string, ...others: string[]): ToolReleases => ({
  latest,
  integrity: Object.fromEntries([OCU_VERSION, ...others, latest].map((v) => [v, `sha512-${v}`])),
})

function setup(
  options: {
    found?: ToolReleases
    automatic?: boolean
    waits?: boolean
    busy?: () => string | null
    verify?: () => Promise<string | null>
    start?: () => Promise<unknown>
    install?: (version: string) => Promise<unknown>
  } = {},
) {
  let saved = {}
  const events: string[] = []
  const install = vi.fn(options.install ?? (async (version: string) => managed(version)))
  const verify = vi.fn(options.verify ?? (async () => null))
  const updates = new OcuUpdates(
    {
      read: () => saved,
      write: (next) => void (saved = next),
      automatic: () => options.automatic ?? true,
      checks: () => true,
      waits: () => options.waits ?? false,
      busy: async () => options.busy?.() ?? null,
      close: async () => void events.push('close'),
      start: async () => {
        events.push(`start ${activeOcu()?.version}`)
        return options.start?.()
      },
      warm: () => void events.push('warm'),
      changed: () => {},
    },
    async () => options.found ?? releases(NEXT),
    install,
    verify,
    5,
  )
  return { updates, install, verify, events }
}

describe('the release to use', () => {
  it('stays inside the major version Ramu supports and never passes what npm calls latest', () => {
    expect(pickRelease(releases(NEXT))).toEqual({ version: NEXT, held: null })
    expect(pickRelease(releases('2.0.0', NEXT))).toEqual({ version: NEXT, held: '2.0.0' })
    expect(pickRelease(releases(OCU_VERSION, NEXT))).toEqual({ version: OCU_VERSION, held: null })
  })

  it('reads npm’s answer without test versions and withdrawn ones', () => {
    const dist = { integrity: 'sha512-x' }
    expect(
      parseReleases(
        JSON.stringify({
          'dist-tags': { latest: '1.1.9' },
          versions: { '1.1.9': { dist }, '1.2.0-beta.1': { dist }, '1.1.8': { dist, deprecated: 'broken' } },
        }),
        'Open Computer Use',
      ),
    ).toEqual({ latest: '1.1.9', integrity: { '1.1.9': 'sha512-x' } })
  })
})

describe('updating by itself', () => {
  it('puts a checked release in place and keeps only the one before it', async () => {
    managed('1.1.2')
    managed(OCU_VERSION)
    setActiveOcu({ version: OCU_VERSION, previous: '1.1.2' })
    const { updates, events } = setup()
    await updates.check()
    expect(updates.status()).toMatchObject({ updateAvailable: true, supportedVersion: NEXT })
    await updates.update(false)
    expect(activeOcu()).toEqual({ version: NEXT, previous: OCU_VERSION })
    expect(ocuExecutable()).toContain(`ocu-${NEXT}`)
    expect(events).toEqual(['close', `start ${NEXT}`, 'warm'])
    expect([has('1.1.2'), has(OCU_VERSION), has(NEXT)]).toEqual([false, true, true])
    expect(updates.status()).toMatchObject({
      installedVersion: NEXT,
      updateAvailable: false,
      previousVersion: OCU_VERSION,
    })
  })

  it('moves an install from an earlier Ramu to the release this one was checked with, also without npm’s list', async () => {
    managed('1.1.2')
    const { updates } = setup({ found: releases(OCU_VERSION) })
    await updates.update(false)
    expect(activeOcu()).toEqual({ version: OCU_VERSION, previous: '1.1.2' })
  })

  it('leaves the working release in use, says why and does not retry one that failed its checks', async () => {
    managed(OCU_VERSION)
    const { updates, install } = setup({
      verify: async () => {
        throw new Error('it is not signed and notarized by the same developer')
      },
    })
    await updates.check()
    await expect(updates.update(false)).rejects.toThrow(/not signed/)
    expect(ocuExecutable()).toContain(`ocu-${OCU_VERSION}`)
    expect(has(NEXT)).toBe(false)
    expect(updates.status().problem).toMatch(/not signed/)
    await updates.update(false)
    expect(install).toHaveBeenCalledOnce()
    // The person can still ask for it again.
    await expect(updates.update(true)).rejects.toThrow(/not signed/)
    expect(install).toHaveBeenCalledTimes(2)
  })

  it('goes back to the earlier release when the new one does not start in its place', async () => {
    managed(OCU_VERSION)
    const { updates, events } = setup({
      start: async () => {
        throw new Error('no answer')
      },
    })
    await updates.check()
    await expect(updates.update(false)).rejects.toThrow(/did not start/)
    expect(activeOcu()).toEqual({ version: OCU_VERSION })
    expect(ocuExecutable()).toContain(`ocu-${OCU_VERSION}`)
    expect(has(NEXT)).toBe(false)
    expect(events.at(-1)).toBe('warm')
  })

  it('tries again later after a failed download, which says nothing about the release', async () => {
    managed(OCU_VERSION)
    let online = false
    const { updates } = setup({
      install: async (version) => {
        if (!online) throw new Error('network is down')
        managed(version)
      },
    })
    await updates.check()
    await expect(updates.update(false)).rejects.toThrow(/network/)
    expect(updates.status().problem).toMatch(/network/)
    online = true
    await updates.update(false)
    expect(activeOcu()?.version).toBe(NEXT)
    expect(updates.status().problem).toBeUndefined()
  })

  it('waits while the computer is used or the Mac is locked, and tells a person who asks', async () => {
    managed(OCU_VERSION)
    let busy: string | null = 'Unlock this Mac first, then update.'
    const { updates, events } = setup({ busy: () => busy })
    await updates.check()
    await expect(updates.update(true)).rejects.toThrow(/Unlock this Mac/)
    const waiting = updates.update(false)
    await vi.waitFor(() => expect(updates.status().phase).toBe('waiting'))
    expect(events).toEqual([])
    expect(ocuExecutable()).toContain(`ocu-${OCU_VERSION}`)
    busy = null
    await waiting
    expect(activeOcu()?.version).toBe(NEXT)
    expect(updates.status().phase).toBeUndefined()
  })

  it('leaves an update that macOS would ask about to the person', async () => {
    managed(OCU_VERSION)
    const { updates } = setup({ verify: async () => 'macOS asks for Accessibility or Screen Recording again' })
    await updates.check()
    await updates.update(false)
    expect(ocuExecutable()).toContain(`ocu-${OCU_VERSION}`)
    expect(updates.status().approval).toMatch(/Accessibility/)
    await updates.update(true)
    expect(activeOcu()?.version).toBe(NEXT)
    expect(updates.status().approval).toBeUndefined()
  })

  it('holds a new major version and says so', async () => {
    managed(OCU_VERSION)
    const { updates, install } = setup({ found: releases('2.0.0') })
    await updates.check()
    await updates.update(false)
    expect(install).not.toHaveBeenCalled()
    expect(updates.status()).toMatchObject({ updateAvailable: false, heldVersion: '2.0.0' })
  })

  it('lets a release wait its day, unless the person takes it now', async () => {
    managed(OCU_VERSION)
    const { updates, install } = setup({ waits: true })
    await updates.check()
    await updates.update(false)
    expect(install).not.toHaveBeenCalled()
    expect(updates.status()).toMatchObject({ updateAvailable: false, waitingVersion: NEXT })
    await updates.update(true)
    expect(activeOcu()?.version).toBe(NEXT)
  })

  it('goes back on request and does not return to that release by itself', async () => {
    managed(OCU_VERSION)
    const { updates, install } = setup()
    await updates.check()
    await updates.update(false)
    await updates.rollBack()
    expect(activeOcu()).toEqual({ version: OCU_VERSION, previous: NEXT })
    await updates.update(false)
    expect(activeOcu()?.version).toBe(OCU_VERSION)
    expect(install).toHaveBeenCalledOnce()
  })

  it('never touches a custom path', async () => {
    managed(OCU_VERSION)
    vi.stubEnv('RAMU_OCU_PATH', join(root, `ocu-${OCU_VERSION}/node_modules/.bin/ocu`))
    const { updates, install } = setup()
    await updates.check()
    await updates.update(true)
    expect(install).not.toHaveBeenCalled()
    expect(updates.status()).toMatchObject({ managed: false, updateAvailable: false })
    expect(updates.status().automatic).toBeUndefined()
  })
})

describe.skipIf(process.platform !== 'darwin')('the schedule', () => {
  it.each([
    [true, NEXT],
    [false, OCU_VERSION],
  ])('looks for a release and installs it only with the setting on (%s)', async (automatic, version) => {
    managed(OCU_VERSION)
    const { updates } = setup({ automatic })
    updates.start(0)
    await vi.waitFor(() => {
      expect(updates.status().phase).toBeUndefined()
      expect(updates.status().supportedVersion).toBe(NEXT)
      expect(ocuExecutable()).toContain(`ocu-${version}`)
    })
    updates.close()
  })
})

const TOOLS: OcuTool[] = [
  ['list_apps'],
  ['list_windows', 'app'],
  ['get_app_state', 'app', 'window_id', 'max_tree_nodes', 'include_ax'],
  ['click', 'app', 'element_index', 'x', 'y', 'mouse_button', 'click_count', 'click_method'],
  ['type_text', 'app', 'text', 'key_method'],
  ['press_key', 'app', 'key', 'key_method'],
  ['set_value', 'app', 'element_index', 'value'],
  ['scroll', 'app', 'element_index', 'direction', 'pages'],
  ['drag', 'app', 'from_x', 'from_y', 'to_x', 'to_y'],
].map(([name, ...args]) => ({
  name: name!,
  inputSchema: { properties: Object.fromEntries(args.map((arg) => [arg, {}])), required: args.slice(0, 1) },
}))

describe('checking a release', () => {
  it('names a missing tool, a missing argument and a new required one', () => {
    expect(toolProblem(TOOLS)).toBeNull()
    expect(toolProblem(TOOLS.filter((tool) => tool.name !== 'drag'))).toMatch(/drag/)
    const changed = (name: string, schema: OcuTool['inputSchema']) =>
      TOOLS.map((tool) => (tool.name === name ? { name, inputSchema: schema } : tool))
    expect(toolProblem(changed('list_windows', { properties: {} }))).toMatch(/no longer takes app/)
    expect(toolProblem(changed('list_apps', { properties: {}, required: ['scope'] }))).toMatch(/now needs scope/)
  })

  const check = (
    options: { tools?: OcuTool[]; signed?: boolean; granted?: boolean; locked?: boolean; apps?: string } = {},
  ) => {
    managed(OCU_VERSION)
    managed(NEXT)
    const calls: { file: string; args: string[]; env?: Record<string, string> }[] = []
    const run = async (file: string, args: string[], env?: Record<string, string>) => {
      calls.push({ file, args, ...(env ? { env } : {}) })
      const next = file.includes(NEXT)
      if (args[0] === '-dv') return { stdout: '', stderr: 'Identifier=com.example.ocu\nTeamIdentifier=ABCDE12345\n' }
      if (args[0] === '--verify' && options.signed === false) throw new Error('code failed to satisfy')
      if (args[0] === 'doctor') {
        const ok = !next || options.granted !== false
        return {
          stdout: JSON.stringify({ allGranted: ok, accessibilityTrusted: ok, screenCaptureGranted: ok }),
          stderr: '',
        }
      }
      if (args[0] === 'locked-use')
        return {
          stdout: JSON.stringify({ enabled: true, clientApproved: true, available: !next || options.locked !== false }),
          stderr: '',
        }
      return { stdout: '', stderr: '' }
    }
    const connect = vi.fn(async () => ({
      listTools: async () => ({ tools: options.tools ?? TOOLS }),
      callTool: async () => ({
        content: [{ type: 'text', text: options.apps ?? 'Finder — com.apple.finder [running]' }],
      }),
      close: async () => {},
    }))
    const result = verifyRelease(NEXT, `sha512-${NEXT}`, OCU_VERSION, run, connect as never)
    return { result, connect, calls }
  }

  it.skipIf(process.platform !== 'darwin')(
    'accepts a release that keeps everything, apart from the one in use',
    async () => {
      const { result, connect, calls } = check()
      await expect(result).resolves.toBeNull()
      expect(connect).toHaveBeenCalledWith(expect.stringContaining(NEXT), false, {
        OPEN_COMPUTER_USE_AGENT_SOCKET_NAMESPACE: 'ramu-update-check',
      })
      // The same developer and app as the one in use, not one written down here.
      expect(calls.find((call) => call.args[0] === '--verify')!.args).toContainEqual(
        expect.stringMatching(/^-R=notarized .*"ABCDE12345" and identifier "com\.example\.ocu"$/),
      )
      expect(calls.filter((call) => /doctor|locked-use/.test(call.args[0]!)).every((call) => call.env)).toBe(true)
    },
  )

  it('refuses a changed package, another signature, missing tools and an empty answer', async () => {
    const other = check()
    await other.result.catch(() => {})
    await expect(verifyRelease(NEXT, 'sha512-other', OCU_VERSION)).rejects.toThrow(/npm published/)
    const unsigned = check({ signed: false })
    await expect(unsigned.result).rejects.toThrow(/not signed/)
    expect(unsigned.connect).not.toHaveBeenCalled()
    await expect(check({ tools: TOOLS.slice(1) }).result).rejects.toThrow(/list_apps/)
    await expect(check({ apps: '' }).result).rejects.toThrow(/list this Mac/)
  })

  it.skipIf(process.platform !== 'darwin')('says when macOS or the lock screen would ask again', async () => {
    await expect(check({ granted: false }).result).resolves.toMatch(/Accessibility/)
    await expect(check({ locked: false }).result).resolves.toMatch(/lock screen/)
  })
})
