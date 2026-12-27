/** The kinds of file Ramu shows as a picture, plays or reads as a document, and the types each is known by. */
export type MediaKind = 'image' | 'video' | 'audio' | 'pdf' | 'model' | 'word' | 'sheet'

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
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  docm: 'application/vnd.ms-word.document.macroenabled.12',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroenabled.12',
  xls: 'application/vnd.ms-excel',
}

const DOCUMENT_KINDS: Record<string, MediaKind> = {
  'application/pdf': 'pdf',
  [BY_EXTENSION.docx!]: 'word',
  [BY_EXTENSION.docm!]: 'word',
  [BY_EXTENSION.doc!]: 'word',
  [BY_EXTENSION.xlsx!]: 'sheet',
  [BY_EXTENSION.xlsm!]: 'sheet',
  [BY_EXTENSION.xls!]: 'sheet',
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
  const type = mimeType && mimeType !== 'application/octet-stream' ? mimeType.toLowerCase() : mediaTypeOfName(name)
  if (!type) return null
  const document = DOCUMENT_KINDS[type]
  if (document) return document
  const group = type.split('/')[0]
  return group === 'image' || group === 'video' || group === 'audio' || group === 'model' ? group : null
}

/** Word and Excel's own format from before 2007, which only another app (or an iPhone's web view) can read. */
export const isOldOfficeFile = (name: string) => /\.(doc|xls)$/i.test(name)

/** Whether a kind of file is read as pages or tables rather than looked at or played. */
export const isDocumentKind = (kind: MediaKind | null): kind is 'pdf' | 'word' | 'sheet' =>
  kind === 'pdf' || kind === 'word' || kind === 'sheet'

/**
 * The address the desktop app streams a video or audio file of a thread's folders from, on this computer or another
 * host. `revision` makes it a new one when the file changed.
 */
export const folderFileUrl = (
  file: { hostId: string; taskId: string; repoId: string; path: string },
  revision: number,
): string =>
  `ramu-media://file/?${new URLSearchParams({ host: file.hostId, thread: file.taskId, folder: file.repoId, path: file.path, v: String(revision) })}`
