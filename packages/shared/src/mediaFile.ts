/** The kinds of file Ramu shows as a picture, plays or reads as a document, and the types each is known by. */
export type MediaKind = 'image' | 'video' | 'audio' | 'pdf' | 'model'

/** Bytes per part when a phone fetches a file in parts: base64-encoded it stays well inside one socket message. */
export const MEDIA_CHUNK_BYTES = 1024 * 1024

const BY_EXTENSION: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  heic: 'image/heic',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  webm: 'video/webm',
  mov: 'video/quicktime',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
}

/** The media type a file name stands for, or null for a file that is not media (source, text, archives). */
export function mediaTypeOfName(name: string): string | null {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? null : (BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? null)
}

/**
 * What a file is, from its type when it has one (an attachment) and its name otherwise (a file in a folder), or null
 * when it is not something to show or play.
 */
export function mediaKind(name: string, mimeType?: string): MediaKind | null {
  const type = mimeType && mimeType !== 'application/octet-stream' ? mimeType : mediaTypeOfName(name)
  if (!type) return null
  if (type === 'application/pdf') return 'pdf'
  const group = type.split('/')[0]
  return group === 'image' || group === 'video' || group === 'audio' || group === 'model' ? group : null
}
