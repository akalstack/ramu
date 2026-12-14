// Fails when a translation catalog gives a key twice in one object. The catalogs merge by union (.gitattributes),
// which leaves that behind when two branches add the same key; this says which key in a second, before the type
// check reports TS1117 for it.
import { globSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { duplicateKeys } from '../packages/shared/src/conflicts.ts'

// The repository to check: this one, or the folder given.
const root = process.argv[2] ?? join(import.meta.dirname, '..')
const found = []
for (const file of globSync('packages/shared/src/locales/*.ts', { cwd: root })) {
  for (const { key, lines } of duplicateKeys(readFileSync(join(root, file), 'utf8')))
    found.push(
      `${relative(root, join(root, file))}:${lines.map((line) => line + 1).join(',')}: '${key}' is given ${lines.length} times`,
    )
}
if (found.length) {
  console.error(
    `Duplicate keys in translation catalogs. Keep one entry for each (main's value after a merge):\n${found.join('\n')}`,
  )
  process.exit(1)
}
