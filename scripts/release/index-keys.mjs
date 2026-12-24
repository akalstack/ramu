// Checks the newest commit of a plugin index checkout the way installed copies do, before it is pushed: follows its key
// lists from the one built into this version of Ramu (keys/2.json, keys/3.json and so on), then checks the commit's
// signature. Reads public keys and signatures only.
//
// Usage: node scripts/release/index-keys.mjs <index folder>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BUILT_IN_INDEX_KEYS, followKeyLists, readKeyList } from '../../apps/server/src/plugins/indexKeys.ts'

const folder = process.argv[2]
if (!folder || !existsSync(join(folder, '.claude-plugin', 'marketplace.json'))) {
  console.error('Usage: node scripts/release/index-keys.mjs <folder of the ramu-plugins checkout>')
  process.exit(2)
}
const show = (list) => {
  console.log(`List ${list.version}`)
  for (const key of list.keys) console.log(`  ${key.id}  ${key.algorithm}  signs: ${key.uses.join(', ')}`)
}
const start = readKeyList(BUILT_IN_INDEX_KEYS)
show(start)
// From the commit, as installed copies read it: the files on disk may have other line ends.
const git = (...args) =>
  execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const read = async (path, limit) => {
  try {
    const text = git('cat-file', 'blob', `HEAD:${path}`)
    return Buffer.byteLength(text) > limit ? null : text
  } catch {
    return null
  }
}
let last
try {
  last = await followKeyLists(start, read, (_, list) => show(list))
} catch (error) {
  console.error(`A list is signed but can't be used: ${error.cause?.message ?? 'its version is not the next one.'}`)
  process.exit(1)
}
const versions = git('ls-tree', '--name-only', 'HEAD', 'keys/')
  .split('\n')
  .flatMap((name) => /^keys\/(\d+)\.json$/.exec(name)?.[1] ?? [])
const unread = versions.map(Number).filter((version) => version > last.version)
if (unread.length) {
  console.error(
    `Installed copies stop at list ${last.version}. Not signed by a key that list trusts: ${unread.join(', ')}`,
  )
  process.exit(1)
}
for (const use of ['index', 'keys'])
  if (!last.keys.some((key) => key.uses.includes(use))) {
    console.error(`This version of Ramu knows no key in list ${last.version} that signs: ${use}`)
    process.exit(1)
  }
const temporary = mkdtempSync(join(tmpdir(), 'ramu-index-keys-'))
try {
  const signers = join(temporary, 'allowed_signers')
  const lines = last.keys.filter((key) => key.uses.includes('index'))
  writeFileSync(signers, lines.map((key) => `* namespaces="git" ${key.algorithm} ${key.key}\n`).join(''))
  const none = join(temporary, 'no-program')
  const settings = [`gpg.ssh.allowedSignersFile=${signers}`, `gpg.program=${none}`, `gpg.x509.program=${none}`]
  git(...settings.flatMap((setting) => ['-c', setting]), 'verify-commit', 'HEAD')
} catch {
  console.error(`The newest commit is not signed by a key that list ${last.version} trusts for the index.`)
  process.exitCode = 1
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
if (!process.exitCode) console.log(`Installed copies of this version end at list ${last.version}.`)
