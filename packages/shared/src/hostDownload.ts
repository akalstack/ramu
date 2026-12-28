/** Where a download from another host stands. `waiting` is one whose connection dropped and goes on by itself. */
export type HostDownloadState = 'running' | 'waiting' | 'done' | 'failed'

/** A file of another host being saved to this computer's Downloads. */
export interface HostDownload {
  id: string
  hostId: string
  taskId: string
  repoId: string
  path: string
  /** What it is called here, which has a number when that name was taken. */
  name: string
  size: number
  received: number
  state: HostDownloadState
  /** Plain words for a failed one. */
  error?: string
}
