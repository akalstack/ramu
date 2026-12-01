import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A Windows named pipe (`\\.\pipe\name`), which stands in for the unix socket file other systems use. */
export const isNamedPipe = (path: string): boolean => /^\\\\[.?]\\pipe\\/i.test(path)

/**
 * Where this profile's service listens for clients on the same machine. Unix socket paths are limited to about 100
 * bytes, so the file lives in the temp directory under a short name. Windows has no socket file a client can open by
 * path, so the service listens on a named pipe; the profile folder is inside the person's own account, which keeps
 * the name theirs.
 */
export function runtimeSocket(userData: string, platform: NodeJS.Platform = process.platform): string {
  const profile = createHash('sha256').update(userData).digest('hex').slice(0, 20)
  if (platform === 'win32') return `\\\\.\\pipe\\ramu-${profile}`
  return join(tmpdir(), `ramu-${process.getuid?.() ?? 'user'}-${profile}.sock`)
}

/**
 * The WebSocket address of a local socket. A pipe name is written without the `//` a file path takes: its backslashes
 * are not allowed where a URL keeps a host name.
 */
export const localSocketUrl = (path: string): string => (isNamedPipe(path) ? `ws+unix:${path}` : `ws+unix://${path}`)
