// Checks the key lists of a plugin index checkout the way installed copies do, before they are pushed: from the list
// built into this version of Ramu through keys/2.json, keys/3.json and so on. Reads public keys and signatures only.
//
// Usage: node scripts/release/index-keys.mjs <index folder>
import { existsSync, readdirSync, readFileSync } from 'node:fs'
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
const read = async (path, limit) => {
  const file = join(folder, path)
  if (!existsSync(file)) return null
  const text = readFileSync(file, 'utf8')
  return Buffer.byteLength(text) > limit ? null : text
}
let last
try {
  last = await followKeyLists(start, read, (_, list) => show(list))
} catch (error) {
  console.error(`A list is signed but can't be used: ${error.cause?.message ?? 'its version is not the next one.'}`)
  process.exit(1)
}
const versions = existsSync(join(folder, 'keys'))
  ? readdirSync(join(folder, 'keys')).flatMap((name) => /^(\d+)\.json$/.exec(name)?.[1] ?? [])
  : []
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
console.log(`Installed copies of this version end at list ${last.version}.`)
