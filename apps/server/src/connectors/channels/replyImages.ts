import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ChannelImage } from './transport'

/** Every app takes a picture this size; Telegram's limit for a photo is the lowest. */
const IMAGE_BYTES = 10 * 1024 * 1024
const IMAGES_PER_REPLY = 6
/** A markdown image, its target in angle brackets or bare; a bare path may hold spaces and one pair of parentheses. */
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(\s*(?:<([^>\n]+)>|((?:[^()\n]|\([^()\n]*\))+?))(?:\s+"[^"\n]*")?\s*\)/g
/** A web or inline image is a link the app can show or follow; anything else is a file on this host. */
const REMOTE = /^(https?|data):/i

export interface LocalImage {
  alt: string
  path: string
}

/**
 * Takes the images that point at files on this host out of a reply: a chat app can't read them, so they go as
 * attachments or not at all.
 */
export function splitImages(reply: string): { text: string; images: LocalImage[] } {
  const images: LocalImage[] = []
  const text = reply.replace(MARKDOWN_IMAGE, (whole, alt: string, angled?: string, bare?: string) => {
    const target = (angled ?? bare ?? '').trim()
    if (REMOTE.test(target)) return whole
    images.push({ alt: alt.trim(), path: target })
    return ''
  })
  if (!images.length) return { text: reply, images }
  return {
    text: text
      .replace(/[ \t]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    images: images.slice(0, IMAGES_PER_REPLY),
  }
}

/**
 * The picture at an absolute path, or null when it can't be sent. Its content decides, not its name, so a reply can't
 * send another kind of file by calling it an image.
 */
export async function readImage(path: string): Promise<ChannelImage | null> {
  try {
    const file = path.startsWith('file:') ? fileURLToPath(path) : decodedPath(path)
    if (!file.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(file)) return null
    const info = await stat(file)
    if (!info.isFile() || info.size > IMAGE_BYTES) return null
    const data = await readFile(file)
    const mime = imageMime(data)
    return mime ? { name: basename(file), mime, data } : null
  } catch {
    return null
  }
}

/** Agents write spaces either as they are or percent-encoded. */
function decodedPath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function imageMime(data: Buffer): ChannelImage['mime'] | null {
  if (data.length < 12) return null
  if (data.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}
