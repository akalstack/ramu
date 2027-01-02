// Fetches the home page's films, which Git doesn't hold, from their own GitHub release before a deploy:
//
//   node scripts/film.mjs
//
// film.json names the release and each file's SHA-256. A file already in place is checked and kept.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const site = resolve(import.meta.dirname, '..')
const { release, files } = JSON.parse(readFileSync(join(site, 'film.json'), 'utf8'))
const matches = (bytes, sum) => createHash('sha256').update(bytes).digest('hex') === sum

await Promise.all(
  Object.entries(files).map(async ([name, sum]) => {
    const file = join(site, 'public/media', name)
    if (existsSync(file)) {
      if (matches(readFileSync(file), sum)) return
      throw new Error(`${name} here is not the one in ${release}. Publish it, or delete it to fetch that one.`)
    }
    const url = `https://github.com/akalstack/ramu/releases/download/${release}/${name}`
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error(`${url} answered ${response.status}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!matches(bytes, sum)) throw new Error(`${name} from ${release} is not the file film.json names`)
    writeFileSync(file, bytes)
    console.log(`${name} from ${release}`)
  }),
)
