// Preview landing: exactly what would land on main now, without landing it. The batch is merged onto current main in a
// temporary checkout, as the lander would, and the combined change comes back with any conflicts named.

/** The most of a preview's combined diff a client is sent; the file list is always whole. */
export const PREVIEW_DIFF_LIMIT = 300_000

export interface LandingPreviewThread {
  taskId: string
  title: string
  /** Merging it stops on these files, so it would go back to its thread; the rest of the preview leaves it out. */
  conflict?: string[]
  /** Its checkout has changes not committed yet; the lander commits them first, the preview leaves them out. */
  uncommitted?: boolean
  /** Main already has everything on its branch. */
  nothing?: boolean
}

export interface LandingPreviewFile {
  path: string
  added: number
  removed: number
  binary?: boolean
}

export interface LandingPreview {
  repoId: string
  repo: string
  defaultBranch: string
  /** Main as the preview merged the batch onto. */
  base: string
  /** In landing order. */
  threads: LandingPreviewThread[]
  files: LandingPreviewFile[]
  diff: string
  /** The diff is longer than `PREVIEW_DIFF_LIMIT` and was cut. */
  truncated: boolean
  /** Generated files the lander rebuilds as it lands; the preview shows them as merged, not rebuilt. */
  generated: string[]
  /** Keys in keyed files both sides gave different values, where main's would be kept. */
  keptMain: number
  at: number
}

/** What the preview's heading says: how many files and lines change, and how many threads conflict. */
export function previewSummary(preview: Pick<LandingPreview, 'files' | 'threads'>): {
  files: number
  added: number
  removed: number
  conflicts: number
} {
  return {
    files: preview.files.length,
    added: preview.files.reduce((sum, file) => sum + file.added, 0),
    removed: preview.files.reduce((sum, file) => sum + file.removed, 0),
    conflicts: preview.threads.filter((thread) => thread.conflict?.length).length,
  }
}

export type DiffTone = 'add' | 'remove' | 'meta' | 'context'

const toneOf = (line: string): DiffTone =>
  line.startsWith('+') && !line.startsWith('+++')
    ? 'add'
    : line.startsWith('-') && !line.startsWith('---')
      ? 'remove'
      : line.startsWith('@@') || line.startsWith('diff ') || line.startsWith('+++') || line.startsWith('---')
        ? 'meta'
        : 'context'

/** A diff's lines as a preview shows them, each with its tone, at most `max`; `more` counts the lines left out. */
export function shownDiffLines(diff: string, max: number): { lines: { text: string; tone: DiffTone }[]; more: number } {
  const all = diff.replace(/\n$/, '').split('\n')
  return {
    lines: all.slice(0, max).map((text) => ({ text, tone: toneOf(text) })),
    more: Math.max(0, all.length - max),
  }
}
