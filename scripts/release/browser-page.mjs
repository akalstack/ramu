// Checks a published copy of Ramu in a browser: every file is the one its list names, the list is the one this checkout
// builds, and it is served with the policy that keeps other code out.
//   node scripts/release/browser-page.mjs [https://address] [--built apps/mobile/dist/browser]
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browserHeaders } from '../../apps/mobile/scripts/browserHeaders.mjs'

export const PAGE = 'https://ramu.akalstack.com'

/** The headers `_headers` gives a path, as the server must send them. */
export function headersFor(path, text = browserHeaders()) {
  const found = new Map()
  for (const block of text.split(/\n\s*\n/)) {
    const [pattern, ...lines] = block.trim().split('\n')
    if (pattern.endsWith('*') ? !path.startsWith(pattern.slice(0, -1)) : path !== pattern) continue
    for (const line of lines.map((entry) => entry.trim())) {
      if (line.startsWith('! ')) found.delete(line.slice(2).toLowerCase())
      else found.set(line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim())
    }
  }
  return found
}

/** Every reason the page at `address` is not the build in `built`; empty when it is. */
export async function pageProblems(address, built, get = fetch) {
  const problems = []
  const read = async (path) => {
    const response = await get(new URL(path, address), {
      redirect: 'manual',
      cache: 'no-store',
      // As a browser asks for a page: Cloudflare adds scripts of its own only to those answers.
      headers: { Accept: 'text/html,*/*' },
      signal: AbortSignal.timeout(30_000),
    })
    if (response.status !== 200) throw new Error(`${path} answered ${response.status}`)
    return { bytes: Buffer.from(await response.arrayBuffer()), headers: response.headers }
  }
  const matches = async (path, sum) => {
    const { bytes, headers } = await read(path)
    if (createHash('sha256').update(bytes).digest('hex') !== sum) problems.push(`${path} is not the published build's`)
    for (const [name, value] of headersFor(path))
      if (headers.get(name) !== value) problems.push(`${path} is served without the expected ${name}`)
  }
  try {
    const list = (await read('/build.json')).bytes.toString('utf8')
    const { version, files } = JSON.parse(list)
    if (built && list !== readFileSync(join(built, 'build.json'), 'utf8'))
      problems.push(`${address} serves another build (Ramu ${version})`)
    // The page's own addresses open the same file.
    const wanted = [
      ['/', files['index.html']],
      ['/pair', files['index.html']],
    ]
    for (const [file, sum] of Object.entries(files))
      wanted.push([`/${file.split('/').map(encodeURIComponent).join('/')}`, sum])
    const next = async () => {
      for (let entry = wanted.shift(); entry; entry = wanted.shift())
        await matches(...entry).catch((error) => problems.push(error.message))
    }
    await Promise.all(Array.from({ length: 8 }, next))
  } catch (error) {
    problems.push(`${address} cannot be checked: ${error.cause?.code ?? error.message}`)
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--built')
  const built = at < 0 ? undefined : resolve(args.splice(at, 2)[1] ?? '')
  if (built && !existsSync(join(built, 'build.json'))) throw new Error(`No build in ${built}`)
  const address = args[0] ?? PAGE
  const problems = await pageProblems(address, built)
  for (const problem of problems.slice(0, 20)) console.error(problem)
  if (problems.length) process.exitCode = 1
  else console.log(`${address} serves ${built ? 'this build' : 'the build it lists'}, unchanged.`)
}
