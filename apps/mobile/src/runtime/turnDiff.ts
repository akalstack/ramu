// A turn's combined diff (the provider's `turn-diff` event) split into files, so the transcript draws each with the
// thread's own diff lines. No React Native in here, so it is unit tested.
import { patchRows } from '@ramu/shared/pullRequests'
import type { DiffLine } from './types'
import { patchDiffLines } from './diff'

export interface TurnDiffFile {
  path: string
  additions: number
  deletions: number
  lines: DiffLine[]
}

/** The path a file section names: the new side, or the old one for a deleted file. */
function sectionPath(header: string[]): string {
  const side = (prefix: string) => {
    const line = header.find((entry) => entry.startsWith(prefix))
    const path = line?.slice(prefix.length).trim().replace(/\t.*$/, '')
    return path && path !== '/dev/null' ? path.replace(/^[ab]\//, '') : undefined
  }
  const git = header.find((line) => line.startsWith('diff --git '))
  return side('+++ ') ?? side('--- ') ?? git?.split(' b/').at(-1)?.trim() ?? ''
}

/** Each file of a unified diff with its hunks; headers, index lines and binary notes are left out. */
export function turnDiffFiles(diff: string): TurnDiffFile[] {
  const files: { header: string[]; body: string[] }[] = []
  for (const line of diff.replace(/\r\n/g, '\n').split('\n')) {
    const current = files.at(-1)
    if (line.startsWith('diff --git ') || !current) files.push({ header: [line], body: [] })
    else if (!current.body.length && !line.startsWith('@@')) current.header.push(line)
    else current.body.push(line)
  }
  return files
    .map(({ header, body }) => {
      // A diff ends with a newline, which would read as one more context line.
      const text = body.join('\n').replace(/\n$/, '')
      const lines = text ? patchDiffLines(patchRows(text)) : []
      return {
        path: sectionPath(header),
        additions: lines.filter((line) => line.type === 'add').length,
        deletions: lines.filter((line) => line.type === 'del').length,
        lines,
      }
    })
    .filter((file) => file.path && file.lines.length)
}
