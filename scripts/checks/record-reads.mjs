// Loaded into the process that runs one test file (a Vitest setup file, or `node --import` for node:test) while
// RAMU_TEST_RECORD names a folder. It writes down every project file the test loaded or read, so test-cache.mjs can tell
// later whether anything the test depends on changed. What it cannot follow (another program working in the project, a
// worker, a walk through folders, a write into the project) marks the file as one to run every time.
import childProcess from 'node:child_process'
import fs from 'node:fs'
import { createRequire, registerHooks, syncBuiltinESMExports } from 'node:module'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import workers from 'node:worker_threads'
import { createHash } from 'node:crypto'

const ROOT = resolve(import.meta.dirname, '../..')
const folder = process.env.RAMU_TEST_RECORD
const write = fs.writeFileSync
const inputs = new Set()
let always = ''

/** The path inside the project, or null for one outside it or in installed packages. */
function inside(path) {
  try {
    if (path instanceof URL || String(path).startsWith('file:')) path = fileURLToPath(path)
  } catch {
    return null
  }
  if (Buffer.isBuffer(path)) path = path.toString()
  if (typeof path !== 'string') return null
  const from = relative(ROOT, isAbsolute(path) ? path : resolve(path))
  if (from.startsWith('..') || isAbsolute(from)) return null
  const parts = from.split(sep)
  return parts.includes('node_modules') || parts[0] === '.git' ? null : parts.join('/') || '.'
}
const noted = (path) => {
  const file = inside(path)
  if (file !== null) inputs.add(file)
}
const never = (why) => (always ||= why)

function patch(target, names, before) {
  for (const name of names) {
    const original = target[name]
    if (typeof original !== 'function') continue
    const wrapped = function (...args) {
      before(name, args)
      return new.target ? Reflect.construct(original, args, original) : Reflect.apply(original, this, args)
    }
    // Such as fs.exists' and exec's promisified forms, and realpath.native.
    Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(original))
    target[name] = wrapped
  }
}

if (folder) {
  const reads = (_, [path]) => noted(path)
  const writes = (name, [path]) => inside(path) !== null && never(`${name} in the project`)
  const walks = (name, args) => {
    noted(args[0])
    if (args[1]?.recursive && inside(args[0]) !== null) never('a walk through project folders')
  }
  const opens = (name, args) => (/[wa+]/.test(String(args[1] ?? 'r')) ? writes(name, args) : reads(name, args))
  const globs = (_, args) => inside(args[1]?.cwd ?? process.cwd()) !== null && never('a glob in the project')
  const from = ['readFile', 'stat', 'lstat', 'access', 'readlink', 'exists', 'statfs', 'watch', 'watchFile']
  const to = [
    'writeFile',
    'appendFile',
    'rm',
    'rmdir',
    'unlink',
    'rename',
    'mkdir',
    'mkdtemp',
    'chmod',
    'truncate',
    'utimes',
    'cp',
  ]
  const both = (names) => names.flatMap((name) => [name, `${name}Sync`])
  patch(fs, both(from), reads)
  patch(fs, ['createReadStream', 'openAsBlob'], reads)
  patch(fs, [...both(to), 'createWriteStream'], writes)
  patch(fs, both(['readdir', 'opendir']), walks)
  patch(fs, both(['open']), opens)
  patch(fs, both(['glob']), globs)
  // The link is what is written; what it points at is the first argument.
  patch(fs, both(['symlink', 'link']), (name, args) => writes(name, [args[1]]))
  patch(fs.promises, ['symlink', 'link'], (name, args) => writes(name, [args[1]]))
  patch(fs, both(['copyFile']), (name, args) => (reads(name, args), writes(name, [args[1]])))
  patch(fs.promises, from, reads)
  patch(fs.promises, to, writes)
  patch(fs.promises, ['readdir', 'opendir'], walks)
  patch(fs.promises, ['open'], opens)
  patch(fs.promises, ['glob'], globs)
  patch(fs.promises, ['copyFile'], (name, args) => (reads(name, args), writes(name, [args[1]])))

  const given = { ...process.env }
  patch(childProcess, ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'], (name, args) => {
    const options = args.find((arg) => arg && typeof arg === 'object' && !Array.isArray(arg)) ?? {}
    const words = [args[0], ...(Array.isArray(args[1]) ? args[1] : [])].map(String)
    const own = Object.entries(options.env ?? {}).filter(([key, value]) => given[key] !== value)
    if (
      inside(options.cwd ?? process.cwd()) !== null ||
      name === 'fork' ||
      [...words, ...own.map(([, value]) => String(value))].some((word) => word.includes(ROOT))
    )
      never('a program started in the project')
  })
  patch(workers, ['Worker'], () => never('a worker thread'))
  syncBuiltinESMExports()

  const loaded = createRequire(import.meta.url).cache
  const save = (test, ok, modules = []) => {
    for (const id of modules) noted(id.split('?')[0])
    // A terminal starts programs from native code, which nothing above sees.
    if (Object.keys(loaded).some((file) => file.includes(`${sep}node-pty${sep}`))) never('a terminal')
    const file = inside(test)
    if (file === null) return
    write(
      join(folder, `${createHash('sha256').update(file).digest('hex').slice(0, 24)}.json`),
      JSON.stringify({ test: file, ok, always, inputs: [...inputs, file] }),
    )
  }
  const worker = globalThis.__vitest_worker__
  if (worker) {
    const { afterAll } = await import('vitest')
    // Ran last: Vitest runs these in reverse, and setup files come first. Whether the file passed, the reporter says.
    afterAll(() => {
      const known = worker.evaluatedModules?.idToModuleMap
      if (!known) never('the loaded modules are unknown')
      save(worker.filepath, null, [...(known?.keys() ?? [])])
    })
  } else {
    const test = process.argv[1]
    registerHooks({
      load(url, context, next) {
        noted(url)
        return next(url, context)
      },
    })
    // The runner itself loads this too, and has no test file of its own.
    if (test && /\.test\.[cm]?[jt]s$/.test(test)) process.on('exit', (code) => save(test, code === 0))
  }
}
