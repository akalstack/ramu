// A doc's pictures: PNG or JPEG files kept with its version and named by the relative path its Markdown shows them at.
import type { InteractiveFile } from '@ramu/shared/interactive'

/** A relative image address as the doc's files name it; null for a web, data or page address. */
export function docImagePath(src: string): string | null {
  if (!src || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/') || src.startsWith('#')) return null
  let path = src.split(/[?#]/)[0]!
  try {
    path = decodeURI(path)
  } catch {
    // A stray % stays as written.
  }
  return path.replace(/^(\.\/)+/, '')
}

export interface DocImage {
  content: string
  bytes: Buffer
  mime: 'image/png' | 'image/jpeg'
  width: number
  height: number
}

/** The doc's images by path, and the files that are not one. */
export function docImages(files: InteractiveFile[]): { images: Map<string, DocImage>; others: string[] } {
  const images = new Map<string, DocImage>()
  const others: string[] = []
  for (const file of files) {
    const bytes = file.encoding === 'base64' ? Buffer.from(file.content, 'base64') : null
    const size = bytes ? imageSize(bytes) : null
    if (bytes && size) images.set(file.path.replace(/^(\.\/)+/, ''), { content: file.content, bytes, ...size })
    else others.push(file.path)
  }
  return { images, others }
}

/** The width and height of a PNG or JPEG, read from its header; null for anything else. */
function imageSize(bytes: Buffer): { width: number; height: number; mime: 'image/png' | 'image/jpeg' } | null {
  if (bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('latin1', 12, 16) === 'IHDR')
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), mime: 'image/png' }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1]!
    const length = bytes.readUInt16BE(at + 2)
    // Start-of-frame markers carry the size; DHT (C4), JPG (C8) and DAC (CC) share the range but do not.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7), mime: 'image/jpeg' }
    at += 2 + length
  }
  return null
}
