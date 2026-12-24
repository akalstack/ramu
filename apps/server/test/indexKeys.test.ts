import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PluginIndex } from '../src/plugins/catalog'
import {
  BUILT_IN_INDEX_KEYS,
  IndexKeys,
  KEY_LIST_NAMESPACE,
  nextKeyList,
  readKeyList,
  type SignedKeyList,
} from '../src/plugins/indexKeys'
import { signingKey, verifyCommit } from '../src/plugins/source'
import { keyList } from './fixtures/indexKeys'

// Every key here is made for the test and deleted with it.
const root = mkdtempSync(join(tmpdir(), 'ramu-index-keys-'))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env }).toString().trim()
interface Key {
  path: string
  pub: string
}
const key = (name: string, type = 'ed25519'): Key => {
  const path = join(root, name)
  execFileSync('ssh-keygen', ['-t', type, '-N', '', '-q', '-C', name, '-f', path])
  return { path, pub: readFileSync(`${path}.pub`, 'utf8').trim() }
}
const sign = (text: string, signer: Key, namespace = KEY_LIST_NAMESPACE) =>
  execFileSync('ssh-keygen', ['-Y', 'sign', '-q', '-n', namespace, '-f', signer.path], { input: text }).toString()
const signed = (value: unknown, ...signers: Key[]): SignedKeyList => {
  const list = JSON.stringify(value, null, 2)
  return { list, signatures: signers.map((signer) => sign(list, signer)).join('') }
}

let online: Key
let offline: Key
let next: Key
let rogue: Key
let start: ReturnType<typeof keyList>
/** A key of a kind this version has never heard of. */
const future = (uses: string[]) => ({ algorithm: 'ssh-mldsa44-ed25519', id: 'SHA256:x', key: { parts: ['a'] }, uses })

beforeAll(() => {
  online = key('online')
  offline = key('offline')
  next = key('next')
  rogue = key('rogue')
  start = keyList(1, [
    { line: online.pub, uses: ['index'] },
    { line: offline.pub, uses: ['keys'] },
  ])
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const rotated = () =>
  keyList(2, [
    { line: next.pub, uses: ['index'] },
    { line: offline.pub, uses: ['keys'] },
  ])
const lines = (list: { keys: { key: string }[] } | null) => list?.keys.map((entry) => entry.key)
const blob = (from: Key) => from.pub.split(' ')[1]!

describe('the key list built into Ramu', () => {
  it('lets the index’s key sign commits only, and the offline key change the list only', () => {
    const list = readKeyList(BUILT_IN_INDEX_KEYS)
    expect(list.version).toBe(1)
    expect(list.keys.map((entry) => [entry.id, entry.uses])).toEqual([
      ['SHA256:edFaUtDhuD/e4SSWk6IYqHumdrMvqQm96M/TguSKwZI', ['index']],
      ['SHA256:7L/oEszdovzcXECvdb6R265cglyI7B0ZMsCLrrbnheY', ['keys']],
    ])
  })
})

describe('the next key list', () => {
  it('takes a new key and drops the old one when a key allowed to change the list signed it', () => {
    const list = nextKeyList(readKeyList(start), signed(rotated(), offline))
    expect(list?.version).toBe(2)
    expect(lines(list)).toEqual([blob(next), blob(offline)])
  })

  it('counts one good signature among others it cannot use', () => {
    const list = signed(rotated(), rogue, offline)
    list.signatures = `-----BEGIN SSH SIGNATURE-----\nAAAA\n-----END SSH SIGNATURE-----\n${list.signatures}`
    expect(nextKeyList(readKeyList(start), list)?.version).toBe(2)
  })

  it('refuses the index key once an offline key is there, a stranger, and no signature', () => {
    const current = readKeyList(start)
    expect(nextKeyList(current, signed(rotated(), online))).toBeNull()
    expect(nextKeyList(current, signed(rotated(), rogue))).toBeNull()
    expect(nextKeyList(current, signed(rotated(), next))).toBeNull()
    expect(nextKeyList(current, signed(rotated()))).toBeNull()
  })

  it('refuses a changed list, a changed signature and one made for another purpose', () => {
    const current = readKeyList(start)
    const good = signed(rotated(), offline)
    expect(nextKeyList(current, { ...good, list: `${good.list} ` })).toBeNull()
    const [head, ...rest] = good.signatures.split('\n')
    const body = rest.slice(0, -2).join('')
    const bytes = Buffer.from(body, 'base64')
    bytes[bytes.length - 1]! ^= 1
    expect(
      nextKeyList(current, {
        ...good,
        signatures: `${head}\n${bytes.toString('base64')}\n-----END SSH SIGNATURE-----\n`,
      }),
    ).toBeNull()
    expect(nextKeyList(current, { ...good, signatures: sign(good.list, offline, 'git') })).toBeNull()
  })

  it('refuses a list that is not the very next one, such as an older one under a newer number', () => {
    const second = nextKeyList(readKeyList(start), signed(rotated(), offline))!
    expect(() => nextKeyList(second, signed(rotated(), offline))).toThrow(/Update Ramu/)
    expect(() => nextKeyList(readKeyList(start), signed({ ...rotated(), version: 3 }, offline))).toThrow(/Update Ramu/)
  })

  it('refuses an empty list, one nobody may change, and a key under another key’s id', () => {
    const current = readKeyList(start)
    const swapped = rotated()
    swapped.keys[0]!.key = blob(rogue)
    for (const list of [
      { ...rotated(), keys: [] },
      keyList(2, [{ line: next.pub, uses: ['index'] }]),
      keyList(2, [{ line: offline.pub, uses: ['keys'] }]),
      swapped,
      { ...rotated(), format: 2 },
    ])
      expect(() => nextKeyList(current, signed(list, offline))).toThrow(/Update Ramu/)
  })

  it('ignores a key of an unknown or missing kind and keeps the ones it knows', () => {
    const list = rotated() as { keys: Record<string, unknown>[] }
    list.keys.push(future(['index', 'keys']), { ...rotated().keys[0], id: 'none', algorithm: undefined })
    list.keys.push({ ...rotated().keys[0], algorithm: 'none' }, { ...rotated().keys[0], algorithm: 'constructor' })
    expect(lines(nextKeyList(readKeyList(start), signed(list, offline)))).toEqual([blob(next), blob(offline)])
  })

  it('checks a key only as its own kind, so a weaker kind of signature by another key is nothing', () => {
    const rsa = key('rsa', 'rsa')
    const current = readKeyList({
      ...start,
      keys: [...start.keys, ...keyList(1, [{ line: rsa.pub, uses: ['keys'] }]).keys],
    })
    expect(nextKeyList(current, signed(rotated(), rsa))).toBeNull()
    expect(() =>
      readKeyList({ ...start, keys: [{ ...keyList(1, [{ line: rsa.pub }]).keys[0], algorithm: 'ssh-ed25519' }] }),
    ).toThrow()
  })
})

describe('a commit’s signature', () => {
  it('passes only as the kind of key asked about, whatever the person’s own keyring or signers trust', async () => {
    const dir = join(root, 'kinds')
    mkdirSync(dir)
    run(dir, 'init', '--quiet', '-b', 'main')
    // The person trusts the rogue key themselves, for their own work.
    const signers = join(root, 'their-signers')
    writeFileSync(signers, `* ${rogue.pub}\n`)
    run(dir, 'config', 'gpg.ssh.allowedSignersFile', signers)
    const commit = (...config: string[]) => {
      const all = ['user.name=Test', 'user.email=test@example.com', ...config]
      run(dir, ...all.flatMap((entry) => ['-c', entry]), 'commit', '--quiet', '--allow-empty', '-S', '-m', 'x')
      return run(dir, 'rev-parse', 'HEAD')
    }
    const ssh = commit('gpg.format=ssh', `user.signingkey=${rogue.path}`)
    run(dir, 'verify-commit', ssh)
    const pgpKey = '-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nnone\n-----END PGP PUBLIC KEY BLOCK-----'
    expect(await verifyCommit(dir, ssh, { kind: 'ssh', key: online.pub })).toBe(false)
    expect(await verifyCommit(dir, ssh, { kind: 'gpg', key: pgpKey })).toBe(false)
    // A stand-in for a PGP program that finds the signer in the person's own keyring.
    // It reads what Git sends first: Git fails when the program ends before that.
    const program = join(root, 'gpg.sh')
    writeFileSync(
      program,
      `#!/bin/sh
case "$*" in
  *--verify*) cat > /dev/null; echo "[GNUPG:] NEWSIG"; echo "[GNUPG:] GOODSIG 0123456789ABCDEF Someone"; echo "[GNUPG:] TRUST_ULTIMATE 0 pgp" ;;
  *) cat > /dev/null; echo "[GNUPG:] SIG_CREATED D" >&2; printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nx\\n-----END PGP SIGNATURE-----\\n' ;;
esac
`,
      { mode: 0o755 },
    )
    if (process.platform === 'win32') return
    run(dir, 'config', 'gpg.program', program)
    const pgp = commit('user.signingkey=x')
    run(dir, 'verify-commit', pgp)
    expect(await verifyCommit(dir, pgp, { kind: 'ssh', key: online.pub })).toBe(false)
  })
})

/** Whether this computer has GnuPG, which a PGP author's plugin needs. */
const havePgp = (() => {
  try {
    execFileSync('gpg', ['--version'], { stdio: 'ignore' })
    return process.platform !== 'win32'
  } catch {
    return false
  }
})()

describe.runIf(havePgp)('a commit signed with PGP', () => {
  it('passes for its author’s key alone, in a folder too deep for an agent’s socket', async () => {
    const home = mkdtempSync('/tmp/ramu-gpg-')
    const gpgEnv = { ...env, GNUPGHOME: home }
    const gpg = (...args: string[]) => execFileSync('gpg', ['--batch', '--quiet', ...args], { env: gpgEnv }).toString()
    try {
      for (const name of ['author', 'other'])
        gpg('--passphrase', '', '--quick-gen-key', `${name}@example.com`, 'ed25519', 'sign', 'never')
      const dir = join(root, 'deep'.repeat(20), 'pgp')
      mkdirSync(dir, { recursive: true })
      run(dir, 'init', '--quiet')
      const config = ['user.name=Test', 'user.email=author@example.com', 'user.signingkey=author@example.com']
      execFileSync(
        'git',
        [...config.flatMap((entry) => ['-c', entry]), 'commit', '--quiet', '--allow-empty', '-S', '-m', 'x'],
        { cwd: dir, env: gpgEnv },
      )
      const commit = run(dir, 'rev-parse', 'HEAD')
      const armored = (name: string) => signingKey(gpg('--armor', '--export', `${name}@example.com`))
      // Settings the person may have for their own commits.
      run(dir, 'config', 'gpg.program', '/nonexistent')
      run(dir, 'config', 'gpg.minTrustLevel', 'ultimate')
      expect(await verifyCommit(dir, commit, armored('author'))).toBe(true)
      expect(await verifyCommit(dir, commit, armored('other'))).toBe(false)
    } finally {
      execFileSync('gpgconf', ['--kill', 'all'], { env: gpgEnv })
      rmSync(home, { recursive: true, force: true })
    }
  })
})

describe('the plugin index and its keys', () => {
  let count = 0
  /** An index repository whose commits are signed by the key given each time. */
  function repository() {
    const dir = join(root, `index-${++count}`)
    mkdirSync(join(dir, '.claude-plugin'), { recursive: true })
    run(dir, 'init', '--quiet', '-b', 'main')
    writeFileSync(join(dir, '.claude-plugin/marketplace.json'), JSON.stringify({ plugins: [] }))
    return {
      dir,
      commit(signer: Key, message = 'index') {
        run(dir, 'add', '-A')
        const config = [
          'user.name=Test',
          'user.email=test@example.com',
          'gpg.format=ssh',
          `user.signingkey=${signer.path}`,
        ]
        run(dir, ...config.flatMap((entry) => ['-c', entry]), 'commit', '--quiet', '--allow-empty', '-S', '-m', message)
        return run(dir, 'rev-parse', 'HEAD')
      },
      list(version: number, list: SignedKeyList) {
        mkdirSync(join(dir, 'keys'), { recursive: true })
        writeFileSync(join(dir, `keys/${version}.json`), list.list)
        writeFileSync(join(dir, `keys/${version}.json.sig`), list.signatures)
      },
    }
  }
  /** One host: what it saved survives into the next `open`. */
  function host(builtIn: unknown = start) {
    let saved: unknown = null
    return {
      saved: () => saved as SignedKeyList[] | null,
      open: (url: string, from: unknown = builtIn) =>
        new PluginIndex({
          url,
          dir: join(root, `host-${++count}`),
          keys: new IndexKeys(from, structuredClone(saved), (lists) => (saved = structuredClone(lists))),
        }),
    }
  }

  it('reads an index without any list, as every index was before', async () => {
    const index = repository()
    const commit = index.commit(online)
    const reader = host()
    expect((await reader.open(index.dir).read()).commit).toBe(commit)
    expect(reader.saved()).toBeNull()
  })

  it('leaves an earlier Ramu, which knows one key, reading an index that brings a list', async () => {
    const index = repository()
    index.list(2, signed(rotated(), offline))
    const commit = index.commit(online)
    expect(await verifyCommit(index.dir, commit, signingKey(online.pub))).toBe(true)
  })

  it('follows every list it missed, then never trusts the retired key again', async () => {
    const index = repository()
    const old = index.commit(online, 'old')
    const reader = host()
    await reader.open(index.dir).read()
    index.list(2, signed(rotated(), offline))
    const spare = key('spare')
    index.list(
      3,
      signed(
        keyList(3, [
          { line: rogue.pub, uses: ['index'] },
          { line: spare.pub, uses: ['keys'] },
        ]),
        offline,
      ),
    )
    const commit = index.commit(rogue)
    expect((await reader.open(index.dir).read()).commit).toBe(commit)
    // The older index again, with its older list or none: signed by a key that is now retired.
    run(index.dir, 'reset', '--quiet', '--hard', old)
    await expect(reader.open(index.dir).read()).rejects.toThrow(/not signed by Akalstack/)
    index.list(2, signed(rotated(), offline))
    index.commit(online)
    await expect(reader.open(index.dir).read()).rejects.toThrow(/not signed by Akalstack/)
  })

  it('retires a key even when the commit that says so is not signed by a trusted one', async () => {
    const index = repository()
    index.commit(online)
    const reader = host()
    const open = reader.open(index.dir)
    await open.read()
    index.list(2, signed(rotated(), offline))
    index.commit(online)
    await expect(open.read({ fresh: true })).rejects.toThrow(/not signed by Akalstack/)
    expect(open.cached()).toBeNull()
    expect(reader.saved()).toHaveLength(1)
  })

  it('drops what a retired key signed even when a later list cannot be used', async () => {
    const index = repository()
    index.commit(online)
    const reader = host().open(index.dir)
    await reader.read()
    index.list(2, signed(rotated(), offline))
    index.list(3, signed({ ...rotated(), version: 3, format: 2 }, offline))
    index.commit(next)
    await expect(reader.read({ fresh: true })).rejects.toThrow(/Update Ramu/)
    expect(reader.cached()).toBeNull()
  })

  it('goes on with the keys it has when a list is not properly signed', async () => {
    const index = repository()
    index.list(2, signed(rotated(), rogue))
    const commit = index.commit(online)
    const reader = host()
    expect((await reader.open(index.dir).read()).commit).toBe(commit)
    expect(reader.saved()).toBeNull()
  })

  it('refuses the index once every key for it is of an unknown kind, and stays there', async () => {
    const index = repository()
    const list = { ...start, version: 2, keys: [start.keys[1], future(['index'])] }
    index.list(2, signed(list, offline))
    index.commit(online)
    const reader = host()
    await expect(reader.open(index.dir).read()).rejects.toThrow(/Update Ramu/)
    rmSync(join(index.dir, 'keys/2.json'))
    index.commit(online)
    await expect(reader.open(index.dir).read()).rejects.toThrow(/Update Ramu/)
  })

  it('returns to the built-in list of a newer Ramu when what it saved does not follow from it', async () => {
    const index = repository()
    // Only one key so far, and whoever stole it moves the host to their own.
    const first = keyList(1, [{ line: online.pub }])
    index.list(2, signed(keyList(2, [{ line: rogue.pub }]), online))
    index.list(3, signed(keyList(3, [{ line: rogue.pub }, { line: next.pub }]), rogue))
    index.commit(rogue)
    const reader = host(first)
    await reader.open(index.dir).read()
    await expect(reader.open(index.dir, rotated()).read()).rejects.toThrow(/not signed by Akalstack/)
    rmSync(join(index.dir, 'keys/3.json'))
    const commit = index.commit(next)
    expect((await reader.open(index.dir, rotated()).read()).commit).toBe(commit)
  })

  it('starts from the built-in list when what it saved is damaged', async () => {
    const index = repository()
    const commit = index.commit(online)
    const keys = new IndexKeys(start, [{ list: '{', signatures: 1 }], () => {})
    const reader = new PluginIndex({ url: index.dir, dir: join(root, `host-${++count}`), keys })
    expect((await reader.read()).commit).toBe(commit)
  })
})
