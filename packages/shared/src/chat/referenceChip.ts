import type { DraftChip } from './composerDraft'
import { localFileLink } from '../workspace/fileLinks'

/**
 * The chip a reference in chat becomes (an `@file`, a folder, a `$skill`, a `/command`, a quote, a saved secret, a thread,
 * a pull request). Desktop and phone
 * draw it with their own inline widgets, using chat/presentation as the shared visual reference. What the chip says, which kind it is and
 * what it opens come from here, so the two cannot drift apart.
 */
export type ReferenceChipKind =
  'file' | 'folder' | 'skill' | 'model' | 'command' | 'quote' | 'secret' | 'thread' | 'pull-request'

export interface ReferenceChip {
  kind: ReferenceChipKind
  /** What the chip shows: a file's name (with `:line`), a skill's name, a quote's text on one line. */
  label: string
  /** The full path or name, for a tooltip and for accessibility. */
  title: string
  /**
   * For file and folder chips: the path as written, which the app resolves against the chat's folders. For a thread its
   * id, and for a pull request its URL.
   */
  target?: string
  /** A thread chip that names a project, which shows a project's mark. */
  project?: boolean
  line?: number
  column?: number
}

const FILE_WITHOUT_EXTENSION = /(?:^|\/)(?:README|LICENSE|Makefile|Dockerfile)$/i

/** A path whose last part has no extension (`apps/web`, `src/`) is most likely a folder; the host decides for sure. */
export function isFolderLike(path: string): boolean {
  return /\/$/.test(path) || !(/\.[^/]+$/.test(path) || FILE_WITHOUT_EXTENSION.test(path))
}

/** A file or folder reference. `label` overrides the shown name (a Markdown link keeps the words its author chose). */
export function fileChip(target: string, label?: string): ReferenceChip | null {
  const local = localFileLink(target)
  if (!local) return null
  const name = local.path.replace(/\/$/, '').split('/').at(-1) || local.path
  return {
    kind: isFolderLike(local.path) ? 'folder' : 'file',
    label: label ?? (local.line ? `${name}:${local.line}` : name),
    title: target,
    target,
    ...(local.line ? { line: local.line, column: local.column } : {}),
  }
}

/**
 * What a file or folder link shows: its author's words, unless those words are only the path again (the link's target,
 * or any one-word path ending in the same name) or an `@file`. Then the chip shows the name, and the full path stays in
 * its title, so a long absolute path does not fill the line and lose its end to an ellipsis.
 */
export function fileChipLabel(chip: ReferenceChip, words: string | undefined): string {
  const written = words?.trim()
  if (!written || written.startsWith('@') || written === chip.target) return chip.label
  const name = chip.label.replace(/:\d+$/, '')
  const pathOnly = !/\s/.test(written) && written.includes('/') && written.replace(/\/$/, '').endsWith(name)
  return pathOnly ? chip.label : written
}

export const skillChip = (name: string): ReferenceChip => ({ kind: 'skill', label: name, title: name })

/** The chip for a reference found in a message or the composer draft. */
export function draftChip(part: Pick<DraftChip, 'kind' | 'label' | 'target'>): ReferenceChip {
  if (part.kind === 'skill') return skillChip(part.target ?? part.label)
  if (part.kind === 'model')
    return { kind: 'model', label: `@${part.target ?? part.label}`, title: part.target ?? part.label }
  if (part.kind === 'file')
    return fileChip(part.target ?? part.label) ?? { kind: 'file', label: part.label, title: part.label }
  // Its tooltip says where the value is; the value itself was never in the message.
  if (part.kind === 'secret') return { kind: 'secret', label: part.label, title: part.target ?? part.label }
  // The link stays out of sight: a thread reads as its title and a pull request as its number and title.
  if (part.kind === 'thread' || part.kind === 'pull-request')
    return { kind: part.kind, label: part.label, title: part.label, ...(part.target ? { target: part.target } : {}) }
  return { kind: part.kind, label: part.label.replace(/\s*\n\s*/g, ' '), title: part.label }
}
