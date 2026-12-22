import { unzipSync, zipSync, type Zippable } from 'fflate'

/** Why an Office file is not shown. `large` is a file past the limits, `broken` one that cannot be read. */
export type OfficeProblem = 'broken' | 'locked' | 'large'

export class OfficeError extends Error {
  constructor(readonly problem: OfficeProblem) {
    super(problem)
  }
}

/** Limits on what a file may unpack to, so a small archive cannot fill the memory. */
export interface ArchiveLimits {
  entries: number
  /** Unpacked bytes of one part, and of everything kept together. */
  part: number
  total: number
}

/** An encrypted Office file, like the formats from before 2007, is an OLE container instead of a zip. */
const OLE = [0xd0, 0xcf, 0x11, 0xe0]

/**
 * The parts of an Office file that `keep` picks, unpacked within `limits`. The sizes an archive declares are added up
 * before anything is unpacked, and a part is never unpacked past its declared size, so a false size cannot get round it.
 */
export function openArchive(
  bytes: Uint8Array,
  keep: (name: string) => boolean,
  limits: ArchiveLimits,
): Record<string, Uint8Array> {
  if (OLE.every((byte, index) => bytes[index] === byte)) throw new OfficeError('locked')
  let entries = 0
  let total = 0
  let parts: Record<string, Uint8Array>
  try {
    parts = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (++entries > limits.entries) throw new OfficeError('large')
        if (!keep(name)) return false
        total += originalSize
        if (originalSize > limits.part || total > limits.total) throw new OfficeError('large')
        return true
      },
    })
  } catch (error) {
    throw error instanceof OfficeError ? error : new OfficeError('broken')
  }
  // Object.create(null): a part named `__proto__` is only a name.
  return Object.assign(Object.create(null) as Record<string, Uint8Array>, parts)
}

const WORD_LIMITS: ArchiveLimits = { entries: 5_000, part: 64 * 1024 * 1024, total: 160 * 1024 * 1024 }
/** XML is drawn as a page element per word or so; past this the window would stop answering. */
const MAX_WORD_XML = 12 * 1024 * 1024

/**
 * A Word file with only what its pages are drawn from: text, styles, pictures and fonts. Macros, embedded files and
 * web page parts are left out, and it is packed without compression, so opening it again costs what is counted here.
 */
export function safeWordFile(bytes: Uint8Array): Uint8Array {
  const parts = openArchive(
    bytes,
    (name) => /\.(xml|rels)$/i.test(name) || /^word\/(media|fonts)\/[^/]+$/i.test(name),
    WORD_LIMITS,
  )
  if (!parts['word/document.xml'] && !parts['_rels/.rels']) throw new OfficeError('broken')
  const xml = Object.entries(parts).reduce((sum, [name, part]) => sum + (/\.xml$/i.test(name) ? part.length : 0), 0)
  if (xml > MAX_WORD_XML) throw new OfficeError('large')
  return zipSync(parts as Zippable, { level: 0 })
}
