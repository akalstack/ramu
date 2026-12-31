import { constants, realpathSync as fsRealpath } from 'node:fs'
import { open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findCredentials } from '@ramu/shared/secrets'
import { redactKnownSecrets } from '../../agent/secretGuard'
import { MAX_SENT_FILE_BYTES } from '../../attachments'
import type { ChannelFile } from './transport'

/** Why a file a reply embeds does not go to a chat app. */
export type FileRefusal =
  | 'gone'
  /** It is not one a **Can ask** sender's thread made or was sent. */
  | 'not-theirs'
  /** It is, or holds, a password or key. */
  | 'secret'
  /** It is in Ramu's own data folder. */
  | 'private'
  | 'large'

export type OutgoingFile = { file: ChannelFile; /** Its path, with links followed. */ path: string } | FileRefusal

export interface FileRules {
  /** Ramu's data folder, which only `held` files leave. */
  dataDir: string
  /** The thread's own attachments: what was sent in it and what it sent. */
  held: { path: string; name: string }[]
  /** Set for a **Can ask** sender's thread: the only folder besides `held` its files come from. */
  only?: string
  /** Where a path that is not absolute starts. */
  cwd?: string
}

/** Folders that hold sign-ins and keys, under the home folder. */
const SECRET_FOLDERS = [
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '.docker',
  '.config/gh',
  '.config/gcloud',
  '.config/op',
  '.claude',
  '.codex',
  '.gemini',
  '.local/share/opencode',
  '.local/share/keyrings',
  '.password-store',
  'Library/Keychains',
]
const SECRET_NAME =
  /^(\.env(\..*)?|.*\.env|id_(rsa|dsa|ecdsa|ed25519)(_sk)?|.*\.(pem|p8|p12|pfx|jks|keystore|kdbx|ppk)|\.netrc|_netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|\.git-credentials|\.dockercfg|credentials(\.(json|ya?ml|toml|ini|csv))?|\.credentials\.json|auth\.json|(client_)?secrets?\.(json|ya?ml|toml|txt)|service[-_]?account.*\.json)$/i
/** Whether a file is named as one that holds passwords or keys. */
export const secretName = (name: string): boolean => SECRET_NAME.test(name)
/** How much of a text file is read for passwords and keys. */
const SCANNED_BYTES = 5 * 1024 * 1024

/** The system's own answer, which also gives a path in its one spelling where case does not matter. */
const realpathSync = fsRealpath.native

const inside = (root: string, path: string) => {
  const from = relative(root, path)
  return from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)
}
const real = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

/** The path an agent wrote, or null when it names no place on this host. Spaces come as they are or percent-encoded. */
function writtenPath(path: string, cwd?: string): string | null {
  let file = path
  try {
    file = path.startsWith('file:') ? fileURLToPath(path) : decodeURIComponent(path)
  } catch {
    // A name with a bare % is meant as it is.
  }
  return isAbsolute(file) ? resolve(file) : cwd ? resolve(cwd, file) : null
}

/**
 * Reads a file for a chat app, or says why it stays here. Links are followed before anything is decided, and the bytes
 * checked are the bytes sent.
 */
export async function readOutgoing(written: string, rules: FileRules): Promise<OutgoingFile> {
  const asked = writtenPath(written, rules.cwd)
  // To someone who may only ask, a file that is not theirs and one that does not exist are the same.
  const missing = rules.only === undefined ? 'gone' : 'not-theirs'
  if (!asked) return missing
  let path: string
  try {
    path = realpathSync(asked)
  } catch {
    return missing
  }
  const held = rules.held.find((file) => real(file.path) === path)
  if (!held) {
    if (rules.only !== undefined && !inside(real(rules.only), path)) return 'not-theirs'
    if (rules.only === undefined && inside(real(rules.dataDir), path)) return 'private'
  }
  const name = held?.name ?? basename(path)
  const home = real(homedir())
  if (
    [name, basename(asked), basename(path)].some(secretName) ||
    SECRET_FOLDERS.some((folder) => inside(join(home, folder), path))
  )
    return 'secret'
  let data: Buffer
  try {
    // Never waits on a pipe, and a link put there meanwhile is not followed.
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const info = await handle.stat()
      if (!info.isFile() || !info.size) return missing
      // Another name for a file kept elsewhere is that file.
      if (rules.only !== undefined && !held && info.nlink > 1) return 'not-theirs'
      if (info.size > MAX_SENT_FILE_BYTES) return 'large'
      data = await handle.readFile()
    } finally {
      await handle.close()
    }
  } catch {
    return missing
  }
  if (holdsSecret(name, data)) return 'secret'
  return { path, file: { name, mime: mimeOf(name, data), data } }
}

/** Whether a file's content, or what a compressed one lists, holds passwords or keys. */
export function holdsSecret(name: string, data: Buffer): boolean {
  if (data.length > 4 && data.readUInt16BE(0) === 0x504b) return zipNames(data).some(secretName)
  if (data.subarray(0, 8000).includes(0)) return false
  if (extname(name).toLowerCase() === '.key') return true
  const text = data.toString('utf8')
  return redactKnownSecrets(text) !== text || findCredentials(text.slice(0, SCANNED_BYTES)).length > 0
}

/** The file names in a ZIP, from its central directory. */
function zipNames(data: Buffer): string[] {
  const names: string[] = []
  const entry = Buffer.from([0x50, 0x4b, 0x01, 0x02])
  for (let at = data.indexOf(entry); at >= 0 && at + 46 <= data.length; at = data.indexOf(entry, at + 46))
    names.push(basename(data.toString('utf8', at + 46, at + 46 + data.readUInt16LE(at + 28))))
  return names
}

const MIMES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
}

/** A picture's content decides, not its name; anything else goes by its name. */
function mimeOf(name: string, data: Buffer): string {
  if (data.length >= 12) {
    if (data.readUInt32BE(0) === 0x89504e47) return 'image/png'
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
    if (data.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
    if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  }
  return MIMES[extname(name).toLowerCase()] ?? 'application/octet-stream'
}

/** Pictures every app shows in the conversation, and together as an album; a GIF is a file there, or it stops moving. */
export const isPhoto = (file: Pick<ChannelFile, 'mime'>) => /^image\/(png|jpeg|webp)$/.test(file.mime)
