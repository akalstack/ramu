import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BACKDROP_IMAGE_ID } from '@ramu/shared/themeBackdrop'
import { THEME_IMAGE_MAX_BYTES } from '@ramu/shared/theme'

/** The picture kinds a background or icon may be, by the bytes they start with. */
const KINDS = [
  {
    type: 'png',
    ext: 'png',
    magic: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  { type: 'jpeg', ext: 'jpg', magic: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    type: 'webp',
    ext: 'webp',
    magic: (b: Buffer) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  },
  { type: 'gif', ext: 'gif', magic: (b: Buffer) => b.toString('latin1', 0, 4) === 'GIF8' },
  {
    // An SVG is only ever drawn as an image, where it runs no script and loads nothing; this just checks it is one.
    type: 'svg+xml',
    ext: 'svg',
    magic: (b: Buffer) => /<svg[\s>]/.test(b.toString('utf8', 0, 4096)),
  },
] as const
const DATA_URL = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,([A-Za-z0-9+/]+=*)$/
/** A generous bound: a few dozen themes, each with two background pictures and up to a full set of icons. */
const MAX_IMAGES = 2000

/**
 * Theme background pictures kept on this computer, named by the SHA-256 of their bytes so a theme can point at one
 * without carrying it and a copy can be checked against its name. Only picture bytes are written, never a path.
 */
export class ThemeImages {
  constructor(private readonly dir: string) {}

  private files(): string[] {
    try {
      return readdirSync(this.dir)
    } catch {
      return []
    }
  }

  /** Stores a picture given as a data URL and returns its id. Anything but a bounded PNG, JPEG or WebP is refused. */
  save(dataUrl: unknown): string {
    const match = typeof dataUrl === 'string' ? DATA_URL.exec(dataUrl) : null
    if (!match) throw new Error('This picture cannot be used as a background.')
    const bytes = Buffer.from(match[2]!, 'base64')
    const kind = KINDS.find((candidate) => candidate.type === match[1])
    if (!kind || !kind.magic(bytes) || bytes.length > THEME_IMAGE_MAX_BYTES)
      throw new Error('This picture cannot be used as a background.')
    const id = createHash('sha256').update(bytes).digest('hex')
    const files = this.files()
    if (files.some((file) => file.startsWith(`${id}.`))) return id
    if (files.length >= MAX_IMAGES) throw new Error('Too many background pictures are kept. Remove some themes first.')
    mkdirSync(this.dir, { recursive: true })
    writeFileSync(join(this.dir, `${id}.${kind.ext}`), bytes)
    return id
  }

  /** The picture as a data URL, or null when it is not on this computer. */
  read(id: unknown): string | null {
    if (typeof id !== 'string' || !BACKDROP_IMAGE_ID.test(id)) return null
    const file = this.files().find((name) => name.startsWith(`${id}.`))
    const kind = KINDS.find((candidate) => file === `${id}.${candidate.ext}`)
    if (!file || !kind) return null
    try {
      return `data:image/${kind.type};base64,${readFileSync(join(this.dir, file)).toString('base64')}`
    } catch {
      return null
    }
  }
}
