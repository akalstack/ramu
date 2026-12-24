// Builds Ramu in a browser into dist/browser: static files any HTTPS server can publish at an address of their own.
// Adds what the export leaves out: a strict content policy (in the page and in `_headers`), the hash of every file in
// `build.json`, and a check that nothing in the page comes from anywhere else.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserHeaders, policyText } from './browserHeaders.mjs'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(process.argv[2] ?? join(app, 'dist/browser'))

// Nothing from this computer's settings goes into the page, so the same commit gives the same files anywhere.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('EXPO_')))
execFileSync(
  process.execPath,
  [
    createRequire(join(app, 'package.json')).resolve('expo/bin/cli'),
    'export',
    '--platform',
    'web',
    '--clear',
    '--output-dir',
    out,
  ],
  {
    cwd: app,
    stdio: 'inherit',
    env: {
      ...env,
      CI: '1',
      EXPO_NO_TELEMETRY: '1',
      EXPO_OFFLINE: '1',
      NODE_OPTIONS: `--require ${JSON.stringify(join(app, 'scripts/stable-css.cjs'))}`,
      // For the web, Expo's experimental tree shaking also drops modules that are used: the page then never connects.
      EXPO_UNSTABLE_TREE_SHAKING: '0',
      EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH: '0',
    },
  },
)
rmSync(join(out, 'metadata.json'), { force: true })

const files = () =>
  readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(out, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
const digest = (file, algorithm, encoding) =>
  createHash(algorithm)
    .update(readFileSync(join(out, file)))
    .digest(encoding)

let page = readFileSync(join(out, 'index.html'), 'utf8')
if (/(?:src|href)="(?!\/[^/])/.test(page)) throw new Error('index.html loads something from another address')
page = page
  .replace(
    /<meta charset="utf-8" \/>/,
    `$&\n    <meta http-equiv="Content-Security-Policy" content="${policyText('meta')}" />\n    <meta name="referrer" content="no-referrer" />\n    <meta name="robots" content="noindex" />`,
  )
  .replace('<script src=', '<script src="/start.js"></script>$&')
  .replace(/<script src="\/([^"]+)"/g, (tag, file) => `${tag} integrity="sha384-${digest(file, 'sha384', 'base64')}"`)
if (!page.includes('Content-Security-Policy') || !page.includes('integrity='))
  throw new Error('The exported index.html changed shape: its policy or script hashes were not added')
writeFileSync(join(out, 'index.html'), page)
writeFileSync(join(out, '_headers'), browserHeaders())

const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
writeFileSync(
  join(out, 'build.json'),
  `${JSON.stringify(
    {
      version,
      files: Object.fromEntries(
        files()
          .filter((file) => file !== 'build.json' && file !== '_headers')
          .map((file) => [file, digest(file, 'sha256', 'hex')]),
      ),
    },
    null,
    2,
  )}\n`,
)
console.log(`Ramu ${version} for a browser: ${out}\nbuild.json SHA-256: ${digest('build.json', 'sha256', 'hex')}`)
