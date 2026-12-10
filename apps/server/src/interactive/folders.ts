import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { access, cp, lstat, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { ARTIFACT_MAX_SERVED, type InteractiveFile } from '@ramu/shared/interactive'
import { KeyedLock } from '../ipc/keyedLock'

/** What a build may serve, as files; a bundler's output is a handful. */
const MAX_SERVED_FILES = 60
/** What a version's folder may hold besides its packages, so one artifact cannot fill the host's disk. */
const MAX_SOURCE_BYTES = 50 * 1024 * 1024
const MAX_SOURCE_FILES = 2000
/** Never copied or committed: installed packages are rebuilt from package.json, and Git keeps its own. */
const SKIPPED = new Set(['node_modules', '.git'])
/** Where a package.json build writes, in the order bundlers default to. */
const OUTPUT_DIRS = ['dist', 'build', 'out']
const TEXT = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'svg', 'txt', 'csv', 'md', 'xml', 'webmanifest'])
/** A staged copy outlives the 30 minutes a preview can still be published. */
const STAGED_FOR = 60 * 60_000
const ID = /^[A-Za-z0-9-]{1,80}$/
const STAGING = '.staging'

/** Where a version's sources come from: a folder staged at preview, the files a version keeps, or an older version. */
export type VersionSource = { staged: string } | { files: InteractiveFile[]; restore?: number }

/**
 * Every artifact is a Git repository in its own folder under Ramu's data folder, and each version is a commit tagged
 * `v‹n›`. Threads build a Page there, or in their own folder, with their own tools; Ramu only copies, commits and reads
 * what they built.
 */
export class ArtifactFolders {
  /**
   * One operation at a time per folder, so a commit, a copy taken from it and its removal run in the order they were
   * asked for, never interleaved.
   */
  private readonly lock = new KeyedLock()

  constructor(readonly root: string) {}

  path(id: string): string {
    if (!ID.test(id)) throw new Error('Invalid artifact id')
    return join(this.root, id)
  }

  /**
   * Copies a folder's sources and build, without its packages, so what was previewed is what a version commits even
   * when the thread keeps editing.
   */
  stage(folder: string, previewId: string): Promise<string> {
    return this.lock.run(resolve(folder), () => this.copyOut(folder, previewId))
  }

  /** Writes files sent inline into a staged folder, so they are served and committed like a thread's own folder. */
  async stageFiles(files: InteractiveFile[], previewId: string): Promise<string> {
    const target = await this.staging(previewId)
    await writeFiles(target, files)
    return target
  }

  /** The staged copy a preview made, while it is kept. */
  staged(previewId: string): string | null {
    if (!ID.test(previewId)) return null
    const path = join(this.root, STAGING, previewId)
    // eslint-disable-next-line no-restricted-syntax -- one stat, inside the publication's SQLite transaction, which cannot await
    return existsSync(path) ? path : null
  }

  /** Writes a version's sources into the artifact's folder and commits them; returns the commit. */
  commit(id: string, version: number, source: VersionSource, message: string): Promise<string> {
    const folder = this.path(id)
    return this.lock.run(folder, async () => {
      await this.ensure(folder)
      await clear(folder)
      if ('staged' in source) await cp(source.staged, folder, { recursive: true })
      else if (source.restore && (await this.hasTag(folder, `v${source.restore}`))) {
        // An older version comes back whole, sources and build, not only what it served.
        await git(folder, 'read-tree', '--reset', `v${source.restore}`)
        await git(folder, 'checkout-index', '--all', '--force')
      } else await writeFiles(folder, source.files)
      for (const args of commitSteps(version, message)) await git(folder, ...args)
      return (await git(folder, 'rev-parse', 'HEAD')).trim()
    })
  }

  /** Duplicate starts another artifact from this one's current files, with a history of its own. */
  async copy(from: string, to: string, message: string): Promise<string | null> {
    const source = this.path(from)
    const staged = await this.lock.run(source, async () =>
      (await exists(join(source, '.git'))) ? this.copyOut(source, to) : null,
    )
    if (!staged) return null
    try {
      return await this.commit(to, 1, { staged }, message)
    } finally {
      await rm(staged, { recursive: true, force: true })
    }
  }

  remove(id: string): Promise<void> {
    const folder = this.path(id)
    return this.lock.run(folder, () => rm(folder, { recursive: true, force: true }))
  }

  private async copyOut(folder: string, previewId: string): Promise<string> {
    if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new Error(`${folder} is not a folder.`)
    const target = await this.staging(previewId)
    let files = 0,
      bytes = 0
    await cp(folder, target, {
      recursive: true,
      dereference: false,
      filter: async (source) => {
        if (SKIPPED.has(source.slice(source.lastIndexOf(sep) + 1))) return false
        // A link could point anywhere on the host, so only real files and folders are copied.
        const entry = await lstat(source)
        if (entry.isSymbolicLink()) return false
        if (entry.isFile()) {
          files++
          bytes += entry.size
        }
        if (files > MAX_SOURCE_FILES || bytes > MAX_SOURCE_BYTES)
          throw new Error(
            `${folder} holds more than ${MAX_SOURCE_FILES} files or ${MAX_SOURCE_BYTES / 1024 / 1024} MB besides node_modules. Keep only the artifact's sources and build there.`,
          )
        return true
      },
    })
    return target
  }

  private async staging(previewId: string): Promise<string> {
    if (!ID.test(previewId)) throw new Error('Invalid preview id')
    const staging = join(this.root, STAGING)
    await mkdir(staging, { recursive: true })
    for (const entry of await readdir(staging)) {
      const at = await stat(join(staging, entry)).catch(() => null)
      if (at && at.mtimeMs < Date.now() - STAGED_FOR) await rm(join(staging, entry), { recursive: true, force: true })
    }
    const target = join(staging, previewId)
    await rm(target, { recursive: true, force: true })
    await mkdir(target, { recursive: true })
    return target
  }

  private async ensure(folder: string) {
    if (await exists(join(folder, '.git'))) return
    await mkdir(folder, { recursive: true })
    await git(folder, 'init', '--quiet', '--initial-branch=main')
    await writeFile(join(folder, '.git', 'info', 'exclude'), EXCLUDE)
  }

  private async hasTag(folder: string, tag: string): Promise<boolean> {
    if (!(await exists(join(folder, '.git')))) return false
    try {
      await git(folder, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`)
      return true
    } catch {
      return false
    }
  }
}

/**
 * The files a folder serves: its build's output when its package.json has a build script, or its own static files.
 * Ramu runs no build; a folder whose build has not run says which command to run. Its `ramu.json`, which declares
 * what the page may use, comes along from the folder's top.
 */
export async function servedFiles(folder: string): Promise<InteractiveFile[]> {
  const manifest = join(folder, 'package.json')
  let output = '.'
  if (await exists(manifest)) {
    let scripts: Record<string, unknown> | undefined
    try {
      scripts = (JSON.parse(await readFile(manifest, 'utf8')) as { scripts?: Record<string, unknown> }).scripts
    } catch {
      throw new Error(`${folder}/package.json is not valid JSON.`)
    }
    if (typeof scripts?.build === 'string') {
      let built: string | undefined
      for (const dir of OUTPUT_DIRS)
        if (await exists(join(folder, dir, 'index.html'))) {
          built = dir
          break
        }
      if (!built)
        throw new Error(
          `${folder} has a build script but no dist/index.html. Run its build (such as npm run build) there, then preview it again.`,
        )
      output = built
    }
  }
  const root = join(folder, output)
  if (!(await exists(join(root, 'index.html'))))
    throw new Error(`${folder} has no index.html. Put the page's entry there, or build it into dist/.`)
  const files: InteractiveFile[] = []
  let bytes = 0
  const add = async (path: string, name: string) => {
    const content = await readFile(path)
    bytes += content.length
    if (bytes > ARTIFACT_MAX_SERVED)
      throw new Error(
        `What ${folder} serves is larger than ${ARTIFACT_MAX_SERVED / 1024 / 1024} MB. Use smaller assets or fewer packages.`,
      )
    files.push(
      TEXT.has(extension(name))
        ? { path: name, content: content.toString('utf8') }
        : { path: name, content: content.toString('base64'), encoding: 'base64' },
    )
    if (files.length > MAX_SERVED_FILES)
      throw new Error(`What ${folder} serves has more than ${MAX_SERVED_FILES} files. Build it into fewer files.`)
  }
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (SKIPPED.has(entry.name) || entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      // A static folder's own build directories and package files are sources, not what it serves.
      if (
        output === '.' &&
        dir === root &&
        (OUTPUT_DIRS.includes(entry.name) || /^(package(-lock)?\.json|README\.md|ramu\.json)$/.test(entry.name))
      )
        continue
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile() && !entry.name.endsWith('.map'))
        await add(path, relative(root, path).split(sep).join('/'))
    }
  }
  await walk(root)
  // index.html first, so a version's file list starts with what it serves.
  files.sort((a, b) => Number(b.path === 'index.html') - Number(a.path === 'index.html'))
  if ((await exists(join(folder, 'ramu.json'))) && !files.some((file) => file.path === 'ramu.json'))
    await add(join(folder, 'ramu.json'), 'ramu.json')
  return files
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  bin: 'application/octet-stream',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  txt: 'text/plain',
  csv: 'text/csv',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
}
const extension = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
/** References that leave the folder (absolute URLs, fragments, data, `ramu:kit`) are left for the runtime policy. */
const external = (ref: string) => /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref) || ref.trim() === ''
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The one document the sandboxed frame runs, from what a folder serves. The frame has no origin to fetch files from,
 * so the entry's stylesheets and scripts (module scripts too, as a bundler writes them) are placed inside it, and the
 * images, fonts and sounds they name become data URLs. A script that loads a second chunk at run time fails in the
 * preview, which says to build into one file.
 */
export function servedDocument(files: InteractiveFile[]): string {
  const byPath = new Map(files.map((file) => [file.path, file]))
  const text = (file: InteractiveFile) =>
    file.encoding === 'base64' ? Buffer.from(file.content, 'base64').toString('utf8') : file.content
  const dataUri = (file: InteractiveFile) => {
    const base64 = file.encoding === 'base64' ? file.content : Buffer.from(file.content, 'utf8').toString('base64')
    return `data:${MIME[extension(file.path)] ?? 'application/octet-stream'};base64,${base64}`
  }
  const find = (from: string, ref: string): InteractiveFile => {
    const clean = decodeURI(ref.split(/[?#]/)[0]!)
    const parts: string[] = []
    const base = clean.startsWith('/') ? '' : from.slice(0, from.lastIndexOf('/') + 1)
    for (const part of (base + clean).split('/')) {
      if (part === '' || part === '.') continue
      if (part === '..') parts.pop()
      else parts.push(part)
    }
    const file = byPath.get(parts.join('/'))
    if (!file) throw new Error(`${from} names ${ref}, which the folder does not serve.`)
    return file
  }
  // Files a script names by path, as bundlers write an imported model: "/assets/fox-1a2b.glb". A loader fetches it,
  // and the frame may fetch only blob: URLs, so the name becomes one, made from the file's bytes when first used.
  const named = files.filter((file) => !/\.(html?|js|mjs|css|json)$/i.test(file.path))
  const used = new Set<InteractiveFile>()
  const script = (file: InteractiveFile) => {
    let code = text(file)
    for (const asset of named)
      code = code.replace(new RegExp(`(["'\`])(?:\\.{0,2}/)*${escapeRegExp(asset.path)}\\1`, 'g'), () => {
        used.add(asset)
        return `ramuAsset(${JSON.stringify(asset.path)})`
      })
    return code.replace(/<\/script/gi, '<\\/script')
  }
  const css = (from: string, body: string, depth = 0): string => {
    if (depth > 8) throw new Error(`Stylesheet imports nest too deeply at ${from}.`)
    return body
      .replace(/@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?\s*;/g, (match, _q, ref: string) => {
        if (external(ref)) return match
        const file = find(from, ref)
        return css(file.path, text(file), depth + 1)
      })
      .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _q, ref: string) =>
        external(ref) ? match : `url(${dataUri(find(from, ref))})`,
      )
      .replace(/<\/style/gi, '<\\/style')
  }
  const attribute = (attrs: string, name: string) =>
    attrs
      .match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
      ?.slice(1)
      .find(Boolean)
  const without = (attrs: string, ...names: string[]) =>
    names.reduce(
      (rest, name) => rest.replace(new RegExp(`\\s${name}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`, 'i'), ''),
      attrs,
    )
  const entry = byPath.get('index.html')
  if (!entry) throw new Error('The folder serves no index.html.')
  // Inline scripts and textarea text are set aside first so markup inside them is never rewritten.
  const held: string[] = []
  const hold = (value: string) => `\u0000ramu-held-${held.push(value) - 1}\u0000`
  const page = text(entry)
    .replace(/<textarea\b[^>]*>[\s\S]*?<\/textarea\s*>/gi, hold)
    .replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (match, attrs: string, body: string) => {
      const src = attribute(attrs, 'src')
      if (!src || external(src) || body.trim()) return hold(match)
      return hold(
        `<script${without(attrs, 'src', 'crossorigin', 'integrity')}>${script(find('index.html', src))}</script>`,
      )
    })
    .replace(/<link\b([^>]*)>/gi, (match, attrs: string) => {
      const href = attribute(attrs, 'href')
      if (!href || external(href)) return match
      const rel = attribute(attrs, 'rel')?.toLowerCase() ?? ''
      if (rel.split(/\s+/).includes('stylesheet')) {
        const file = find('index.html', href)
        return `<style>${css(file.path, text(file))}</style>`
      }
      // Preloads, icons and manifests name files the frame cannot fetch; what they point at is already inside.
      return ''
    })
    .replace(
      /<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi,
      (_match, attrs: string, body: string) => `<style${attrs}>${css('index.html', body)}</style>`,
    )
    .replace(
      /(<(?:img|source|audio|video|track|image|use|input|embed)\b[^>]*?\s)(src|poster|href|xlink:href)(\s*=\s*)(["'])([^"']*)\4/gi,
      (match, start: string, name: string, equals: string, quote: string, ref: string) =>
        external(ref) ? match : `${start}${name}${equals}${quote}${dataUri(find('index.html', ref))}${quote}`,
    )
    .replace(
      /(\sstyle\s*=\s*)(["'])([^"']*url\([^"']*)\2/gi,
      (_match, prefix: string, quote: string, body: string) => `${prefix}${quote}${css('index.html', body)}${quote}`,
    )
    // eslint-disable-next-line no-control-regex -- NUL delimits held placeholders; stripped input cannot contain it
    .replace(/\u0000ramu-held-(\d+)\u0000/g, (_match, index: string) => held[Number(index)]!)
  if (!used.size) return page
  const data = Object.fromEntries(
    [...used].map((file) => [
      file.path,
      file.encoding === 'base64' ? file.content : Buffer.from(file.content, 'utf8').toString('base64'),
    ]),
  )
  const types = Object.fromEntries([...used].map((file) => [file.path, MIME[extension(file.path)] ?? '']))
  return `<script type="application/json" id="ramu-assets">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script>${ASSET_RUNTIME.replace('TYPES', JSON.stringify(types).replace(/</g, '\\u003c'))}</script>${page}`
}

/** Turns a file the page carries into a blob: URL on first use, which loaders and media may fetch inside the frame. */
const ASSET_RUNTIME = `(()=>{const d=JSON.parse(document.getElementById('ramu-assets').textContent),t=TYPES,m={};Object.defineProperty(window,'ramuAsset',{value:p=>{if(m[p])return m[p];const s=atob(d[p]),a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return m[p]=URL.createObjectURL(new Blob([a],{type:t[p]||'application/octet-stream'}))}})})()`

/** The files a version keeps, written into a folder; paths stay inside it. */
async function writeFiles(folder: string, files: InteractiveFile[]) {
  for (const file of files) {
    const target = inside(folder, file)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytesOf(file))
  }
}

function inside(folder: string, file: InteractiveFile): string {
  const target = resolve(folder, file.path)
  const path = relative(folder, target)
  if (!path || path.startsWith('..') || path.startsWith(sep) || file.path.startsWith('/'))
    throw new Error(`Invalid file path ${JSON.stringify(file.path)}. Use relative paths like "src/app.js".`)
  return target
}

const bytesOf = (file: InteractiveFile) => Buffer.from(file.content, file.encoding === 'base64' ? 'base64' : 'utf8')

/* eslint-disable no-restricted-syntax -- a one-off step of the database upgrade, inside its transaction and before any
   request is served, so it stays synchronous */
/**
 * Gives every kept artifact its folder once, with its current version committed from what that version keeps, so a
 * thread can build the next one there. One that cannot be written gets its folder with its next version instead.
 */
export function commitArtifactFolders(db: DatabaseSync, root: string) {
  const folders = new ArtifactFolders(root)
  const commit = (folder: string, version: number, files: InteractiveFile[], message: string) => {
    if (!existsSync(join(folder, '.git'))) {
      mkdirSync(folder, { recursive: true })
      gitSync(folder, 'init', '--quiet', '--initial-branch=main')
      writeFileSync(join(folder, '.git', 'info', 'exclude'), EXCLUDE)
    }
    for (const entry of readdirSync(folder))
      if (!SKIPPED.has(entry)) rmSync(join(folder, entry), { recursive: true, force: true })
    for (const file of files) {
      const target = inside(folder, file)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, bytesOf(file))
    }
    for (const args of commitSteps(version, message)) gitSync(folder, ...args)
    return gitSync(folder, 'rev-parse', 'HEAD').trim()
  }
  const rows = db
    .prepare(
      'SELECT v.artifact_id AS id, v.reference, v.html, v.files FROM artifacts a JOIN artifact_versions v ON v.artifact_id=a.id AND v.version=a.current_version',
    )
    .all() as { id: string; reference: string; html: string; files: string | null }[]
  const update = db.prepare('UPDATE artifact_versions SET reference=? WHERE artifact_id=? AND version=?')
  for (const row of rows) {
    const reference = JSON.parse(row.reference) as { version: number; title: string; changes?: string }
    const files = row.files ? (JSON.parse(row.files) as InteractiveFile[]) : [{ path: 'index.html', content: row.html }]
    try {
      const hash = commit(folders.path(row.id), reference.version, files, reference.changes ?? reference.title)
      update.run(JSON.stringify({ ...reference, commit: hash }), row.id, reference.version)
    } catch {
      rmSync(folders.path(row.id), { recursive: true, force: true })
    }
  }
}

function gitSync(folder: string, ...args: string[]): string {
  return execFileSync('git', gitArgs(folder, args), {
    encoding: 'utf8',
    timeout: 30_000,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: GIT_ENV,
  })
}
/* eslint-enable no-restricted-syntax */

async function clear(folder: string) {
  for (const entry of await readdir(folder))
    if (!SKIPPED.has(entry)) await rm(join(folder, entry), { recursive: true, force: true })
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

/** A thread that builds here installs packages beside the sources; they are rebuilt, never committed. */
const EXCLUDE = 'node_modules/\n'

const commitSteps = (version: number, message: string) => [
  ['add', '--all'],
  ['commit', '--quiet', '--allow-empty', '--no-verify', '-m', message.slice(0, 300) || `v${version}`],
  ['tag', '--force', `v${version}`],
]

/** Commits carry Ramu's name and skip the person's hooks and signing, which would stall or fail an unattended write. */
const gitArgs = (folder: string, args: string[]) => [
  '-C',
  folder,
  '-c',
  'user.name=Ramu',
  '-c',
  'user.email=artifacts@ramu.invalid',
  '-c',
  'commit.gpgsign=false',
  '-c',
  'tag.gpgsign=false',
  '-c',
  'core.hooksPath=/dev/null',
  ...args,
]

const execFileAsync = promisify(execFile)

async function git(folder: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', gitArgs(folder, args), {
    encoding: 'utf8',
    timeout: 30_000,
    env: GIT_ENV,
  })
  return stdout
}

/** Without a thread's own Git variables, which would point these commands at its repository instead. */
const GIT_ENV = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR)$/.test(key),
  ),
)
