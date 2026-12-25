import { rmSync } from 'node:fs'
import { access, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  PROJECT_ICON_MAX_BYTES,
  PROJECT_ICON_MIMES,
  type ProjectIconCandidate,
  type ProjectIconChoice,
  type ProjectIconImage,
  type ProjectIconInfo,
  type ProjectIconMime,
} from '@ramu/shared/projectIcon'

/** A found icon file larger than this is a poster or a screenshot, not an icon. */
export const DETECT_MAX_BYTES = 256 * 1024
/**
 * How long a detection is trusted without a look. After that, the places it looked are checked for changes, which costs
 * a stat each, and only a change reads the folder again. Devices ask again on every workspace change, so this also
 * bounds the work a burst of changes causes.
 */
const RECHECK_MS = 5_000
/** Monorepo packages looked into, so a folder of hundreds of packages stays a quick look. */
const MAX_PACKAGES = 24
const MAX_CANDIDATES = 12
const MANIFEST_MAX_BYTES = 64 * 1024

/** File names that mean an icon, best first. A logo can be a wide wordmark, so square-by-name names come before it. */
const STEMS = ['favicon', 'icon', 'app-icon', 'apple-touch-icon', 'apple-icon', 'logo', 'logo-mark', 'mark']
const EXTENSIONS = ['svg', 'png', 'ico']
const NAME = new RegExp(`^(${STEMS.join('|')})(?:[-_@.]?[\\w@.-]*?)?\\.(${EXTENSIONS.join('|')})$`, 'i')

/** Folders an app keeps its icons in, relative to the project or one of its packages, most telling first. */
const ROOT_FOLDERS = ['', 'public', 'static', 'app', 'src/app', 'assets', 'src/assets', 'build', 'resources', '.github']
const PACKAGE_FOLDERS = ['public', 'static', 'app', 'src/app', 'assets', 'build', 'resources']
/** Expo and Tauri keep their icon where their own config says, or in their usual place. */
const APP_MANIFESTS = ['app.json']
const TAURI_ICONS = ['src-tauri/icons/icon.png', 'src-tauri/icons/128x128@2x.png', 'src-tauri/icons/128x128.png']

type Saved = { kind: 'initials' } | { kind: 'custom'; mime: ProjectIconMime; at: number }

interface Found {
  /** Relative to the project folder, with `/` separators. */
  path: string
  file: string
  mime: ProjectIconMime
  bytes: Buffer
  mtimeMs: number
}

const iconKey = (projectId: string) => `project-icon:${projectId}`

/** What an icon file is, from its first bytes; null for anything that is not an image an icon can be. */
export function sniffImage(bytes: Buffer): ProjectIconMime | null {
  if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp'
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.toString('latin1', 0, 6))) return 'image/gif'
  if (bytes.length >= 6 && bytes.readUInt32BE(0) === 0x00000100 && bytes.readUInt16LE(4) > 0) return 'image/x-icon'
  const head = bytes.subarray(0, 2048).toString('utf8').trimStart()
  if (head.startsWith('<') && /<svg[\s>]/i.test(bytes.toString('utf8'))) return 'image/svg+xml'
  return null
}

/**
 * Whether an image is shaped like an icon: about square and not tiny. A wide wordmark or banner is skipped so a square
 * mark further down the list wins. Sizes it cannot read (an SVG without a viewBox, an ICO) count as square.
 */
function iconShaped(mime: ProjectIconMime, bytes: Buffer): boolean {
  let size: [number, number] | null = null
  if (mime === 'image/png' && bytes.length >= 24) size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  else if (mime === 'image/svg+xml') {
    const tag = /<svg\b[^>]*>/i.exec(bytes.toString('utf8'))?.[0] ?? ''
    const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag)
    const width = /\swidth\s*=\s*["']\s*([\d.]+)\s*(?:px)?["']/i.exec(tag)
    const height = /\sheight\s*=\s*["']\s*([\d.]+)\s*(?:px)?["']/i.exec(tag)
    if (box) size = [Number(box[1]), Number(box[2])]
    else if (width && height) size = [Number(width[1]), Number(height[1])]
  }
  if (!size) return true
  const [w, h] = size
  if (!(w > 0 && h > 0)) return false
  if (mime === 'image/png' && Math.min(w, h) < 16) return false
  return w / h <= 1.25 && h / w <= 1.25
}

/** SVG that could run code or pull in other content if a device ever drew it outside an image element. */
const UNSAFE_SVG = /<script|<foreignObject|\son\w+\s*=|javascript:/i

function usableImage(bytes: Buffer, max: number): ProjectIconMime | null {
  if (!bytes.length || bytes.length > max) return null
  const mime = sniffImage(bytes)
  if (!mime) return null
  if (mime === 'image/svg+xml' && UNSAFE_SVG.test(bytes.toString('utf8'))) return null
  return mime
}

const within = (root: string, target: string) => target === root || target.startsWith(root + sep)

/** Reads a file in the project, refusing one outside it (through a link or `..`) or one too large. */
async function readInside(
  root: string,
  path: string,
  max: number,
): Promise<{ file: string; bytes: Buffer; mtimeMs: number } | null> {
  try {
    // Only where the path really leads counts: a link or `..` that leaves the folder is refused.
    const real = await realpath(resolve(root, path))
    if (!within(root, real)) return null
    const info = await stat(real)
    if (!info.isFile() || info.size > max || info.size === 0) return null
    return { file: real, bytes: await readFile(real), mtimeMs: info.mtimeMs }
  } catch {
    return null
  }
}

/** Every path a detection looked at, so a later look can tell whether anything it saw changed. */
type Looked = Set<string>

async function listDir(root: string, folder: string, looked?: Looked): Promise<string[]> {
  const dir = resolve(root, folder)
  looked?.add(dir)
  try {
    if (!within(root, await realpath(dir))) return []
    return await readdir(dir)
  } catch {
    return []
  }
}

const rank = (name: string) => {
  const match = NAME.exec(name)
  if (!match) return null
  const stem = STEMS.indexOf(match[1]!.toLowerCase())
  const ext = EXTENSIONS.indexOf(match[2]!.toLowerCase())
  // The plain name (`icon.svg`) before its size variants (`icon-192.png`), SVG before PNG before ICO.
  return stem * 100 + ext * 10 + Math.min(name.length - match[1]!.length - match[2]!.length - 1, 9)
}

/** Icon files in one folder, best first. */
async function inFolder(root: string, folder: string, looked?: Looked): Promise<string[]> {
  return (await listDir(root, folder, looked))
    .map((name) => ({ name, rank: rank(name) }))
    .filter((entry): entry is { name: string; rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => (folder ? `${folder}/${entry.name}` : entry.name))
}

/** The icon an Expo `app.json` names, relative to the project. */
async function manifestIcon(root: string, manifest: string, looked?: Looked): Promise<string[]> {
  looked?.add(resolve(root, manifest))
  const read = await readInside(root, manifest, MANIFEST_MAX_BYTES)
  if (!read) return []
  try {
    const parsed: unknown = JSON.parse(read.bytes.toString('utf8'))
    const expo = parsed && typeof parsed === 'object' && 'expo' in parsed ? parsed.expo : parsed
    const icon = expo && typeof expo === 'object' && 'icon' in expo ? expo.icon : null
    if (typeof icon !== 'string' || !icon || isAbsolute(icon)) return []
    return [
      relative(root, resolve(root, dirname(manifest), icon))
        .split(sep)
        .join('/'),
    ]
  } catch {
    return []
  }
}

/** Every place an icon could be, in the order they are tried: the project's own folders, then its packages'. */
async function* candidatePaths(root: string, looked?: Looked): AsyncGenerator<string> {
  for (const folder of ROOT_FOLDERS) yield* await inFolder(root, folder, looked)
  for (const manifest of APP_MANIFESTS) yield* await manifestIcon(root, manifest, looked)
  yield* TAURI_ICONS
  const packages: string[] = []
  for (const parent of ['apps', 'packages'])
    packages.push(
      ...(await listDir(root, parent, looked))
        .filter((name) => !name.startsWith('.'))
        .sort()
        .map((name) => `${parent}/${name}`),
    )
  for (const pkg of packages.slice(0, MAX_PACKAGES)) {
    for (const folder of PACKAGE_FOLDERS) yield* await inFolder(root, `${pkg}/${folder}`, looked)
    for (const manifest of APP_MANIFESTS) yield* await manifestIcon(root, `${pkg}/${manifest}`, looked)
    for (const icon of TAURI_ICONS) yield `${pkg}/${icon}`
  }
}

/**
 * Icons found in a project folder, best first: square SVG and PNG favicons and app icons in the usual places, under
 * {@link DETECT_MAX_BYTES}, never through a link that leads out of the folder.
 */
export async function detectProjectIcons(folder: string, limit = 1, looked?: Looked): Promise<Found[]> {
  let root: string
  try {
    root = await realpath(folder)
  } catch {
    looked?.add(resolve(folder))
    return []
  }
  const found: Found[] = []
  const seen = new Set<string>()
  for await (const path of candidatePaths(root, looked)) {
    if (seen.has(path)) continue
    seen.add(path)
    looked?.add(resolve(root, path))
    const read = await readInside(root, path, DETECT_MAX_BYTES)
    if (!read || seen.has(read.file)) continue
    seen.add(read.file)
    const mime = usableImage(read.bytes, DETECT_MAX_BYTES)
    if (!mime || !iconShaped(mime, read.bytes)) continue
    found.push({ path, file: read.file, mime, bytes: read.bytes, mtimeMs: read.mtimeMs })
    if (found.length >= limit) break
  }
  return found
}

/** When each looked-at path last changed, or that it was missing: equal stamps mean a detection still holds. */
async function stamp(looked: Looked): Promise<string> {
  const stamps = await Promise.all(
    [...looked].sort().map((path) =>
      stat(path).then(
        (info) => `${path}:${info.mtimeMs}:${info.size}`,
        () => `${path}:-`,
      ),
    ),
  )
  return stamps.join('\n')
}

const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString('base64')}`

interface Detection {
  folder: string
  found: Found | null
  looked: Looked
  /** {@link stamp} of `looked` when `found` was decided. */
  stamp: string
  checkedAt: number
  pending?: Promise<Found | null>
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

interface Store {
  get<T>(key: string, fallback: T): T
  set(key: string, value: unknown): void
}

/**
 * Each project's icon on this host: the image the person chose (a copy kept in `dir`), else the one found in its
 * folder, else its initials. The choice is the host's, so every device shows the same icon.
 */
export class ProjectIcons {
  /** Per project, the last detection in its folder; a project moved to another folder is detected afresh. */
  private readonly detected = new Map<string, Detection>()

  constructor(
    /** Where chosen images are kept; read when first needed. */
    private readonly dir: () => string,
    private readonly folderOf: (projectId: string) => string | null,
    private readonly store: Store,
    private readonly now: () => number = Date.now,
  ) {}

  async info(projectId: string): Promise<ProjectIconInfo> {
    const saved = this.saved(projectId)
    if (saved?.kind === 'initials') return { source: 'initials', key: '' }
    if (saved?.kind === 'custom' && (await exists(this.file(projectId))))
      return { source: 'custom', key: `c${saved.at}`, mime: saved.mime }
    const found = await this.detect(projectId)
    if (!found) return { source: 'none', key: '' }
    return {
      source: 'detected',
      key: `d${found.mtimeMs}:${found.bytes.length}:${found.path}`,
      path: found.path,
      mime: found.mime,
    }
  }

  async image(projectId: string): Promise<ProjectIconImage | null> {
    const info = await this.info(projectId)
    if (info.source === 'custom') {
      const bytes = await readFile(this.file(projectId))
      return { key: info.key, src: dataUrl(info.mime!, bytes) }
    }
    if (info.source !== 'detected') return null
    const found = this.detected.get(projectId)?.found
    return found ? { key: info.key, src: dataUrl(found.mime, found.bytes) } : null
  }

  async candidates(projectId: string): Promise<ProjectIconCandidate[]> {
    const folder = this.folderOf(projectId)
    if (!folder) return []
    return (await detectProjectIcons(folder, MAX_CANDIDATES)).map((found) => ({
      path: found.path,
      src: dataUrl(found.mime, found.bytes),
    }))
  }

  async set(projectId: string, choice: ProjectIconChoice): Promise<ProjectIconInfo> {
    if (choice.kind === 'detected') {
      await this.removeCopy(projectId)
      this.store.set(iconKey(projectId), null)
    } else if (choice.kind === 'initials') {
      await this.removeCopy(projectId)
      this.store.set(iconKey(projectId), { kind: 'initials' } satisfies Saved)
    } else {
      const bytes = choice.kind === 'upload' ? this.decode(choice.data) : await this.projectFile(projectId, choice.path)
      const mime = usableImage(bytes, PROJECT_ICON_MAX_BYTES)
      if (!mime || mime === 'image/x-icon' || (choice.kind === 'upload' && mime !== choice.mime))
        throw new Error('Choose a PNG, JPEG, WebP, GIF or SVG image.')
      await mkdir(this.dir(), { recursive: true })
      await writeFile(this.file(projectId), bytes)
      // Strictly increasing, so a second change within the same millisecond still reads as new on every device.
      const previous = this.saved(projectId)
      const at = Math.max(this.now(), previous?.kind === 'custom' ? previous.at + 1 : 0)
      this.store.set(iconKey(projectId), { kind: 'custom', mime, at } satisfies Saved)
    }
    return this.info(projectId)
  }

  /** A removed project's choice and its copy go with it. */
  forget(projectId: string): void {
    // Removing a project is rare and the copy is one small file, so it goes before the choice that names it is cleared.
    if (this.store.get<Saved | null>(iconKey(projectId), null)?.kind === 'custom')
      rmSync(this.file(projectId), { force: true })
    this.store.set(iconKey(projectId), null)
    this.detected.delete(projectId)
  }

  private saved(projectId: string): Saved | null {
    const value = this.store.get<Saved | null>(iconKey(projectId), null)
    if (value?.kind === 'initials') return value
    if (value?.kind === 'custom' && (PROJECT_ICON_MIMES as readonly string[]).includes(value.mime)) return value
    return null
  }

  private async detect(projectId: string): Promise<Found | null> {
    const folder = this.folderOf(projectId)
    if (!folder) return null
    const cached = this.detected.get(projectId)
    if (cached?.folder === folder) {
      // Requests arriving together share one look.
      if (cached.pending) return cached.pending
      if (this.now() - cached.checkedAt < RECHECK_MS) return cached.found
      cached.pending = stamp(cached.looked).then((current) => {
        if (current !== cached.stamp) return this.redetect(projectId, folder)
        cached.checkedAt = this.now()
        cached.pending = undefined
        return cached.found
      })
      return cached.pending
    }
    return this.redetect(projectId, folder)
  }

  private redetect(projectId: string, folder: string): Promise<Found | null> {
    const looked: Looked = new Set()
    const entry: Detection = { folder, found: null, looked, stamp: '', checkedAt: this.now() }
    entry.pending = detectProjectIcons(folder, 1, looked).then(async (found) => {
      entry.found = found[0] ?? null
      entry.stamp = await stamp(looked)
      entry.checkedAt = this.now()
      entry.pending = undefined
      return entry.found
    })
    this.detected.set(projectId, entry)
    return entry.pending
  }

  private file(projectId: string): string {
    if (!/^[\w-]{1,100}$/.test(projectId)) throw new Error('Unknown repository')
    return join(this.dir(), `${projectId}.icon`)
  }

  private async removeCopy(projectId: string): Promise<void> {
    // Only a chosen image has a copy; a project that never had one is left alone.
    if (this.store.get<Saved | null>(iconKey(projectId), null)?.kind === 'custom')
      await rm(this.file(projectId), { force: true })
  }

  private decode(data: string): Buffer {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new Error('The image could not be read.')
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > PROJECT_ICON_MAX_BYTES) throw new Error('This image is too large for an icon.')
    return bytes
  }

  private async projectFile(projectId: string, path: string): Promise<Buffer> {
    const folder = this.folderOf(projectId)
    let root: string
    try {
      root = await realpath(folder ?? '')
    } catch {
      throw new Error('This repository has no folder')
    }
    const read = await readInside(root, path, PROJECT_ICON_MAX_BYTES)
    if (!read) throw new Error('Choose an image inside the repository, at most 512 KB.')
    return read.bytes
  }
}
