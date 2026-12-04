import { DOC_SOURCE_FILE, type ArtifactKind } from './artifacts'
import {
  interactiveCsp,
  interactiveHtml,
  interactiveStyles,
  readInteractiveState,
  type InteractiveDocument,
} from './interactive'
/**
 * Runnable export adds the isolated runtime and declared scenario. Source export adds no script or scenario, only the
 * theme tokens and base styles the saved source is written against, so it looks the same when opened on its own.
 * `theme` is the palette the reader was viewing; without it the defaults follow the system appearance.
 */
export function interactiveExport(
  document: InteractiveDocument,
  state: unknown,
  raw = false,
  theme?: Record<string, string>,
) {
  const id = document.reference.id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80) || 'content'
  return {
    name: `interactive-${id}-v${document.reference.version}${raw ? '-source' : ''}.html`,
    html: raw
      ? `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${interactiveCsp(document.reference.network)}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${document.reference.title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</title><style data-ramu-theme>${interactiveStyles(theme)}</style></head><body>${document.html}</body></html>`
      : interactiveHtml(document.html, 'export', readInteractiveState(state), theme, document.reference.network),
    mimeType: 'text/html' as const,
  }
}

/** A file an artifact exports, ready to download or hand to the share sheet. */
export interface ExportedFile {
  name: string
  /** Text, or the bytes as base64 when encoding says so. */
  content: string
  mimeType: string
  encoding?: 'base64'
}

/** Files the host makes in its headless browser or with a writer library, kept with the version they were made from. */
export const HOST_EXPORT_FORMATS = ['pdf', 'docx'] as const
export type HostExportFormat = (typeof HOST_EXPORT_FORMATS)[number]

/** What the host can make for a kind: every kind prints to PDF, and a doc also writes a Word file. */
export function hostExportFormats(kind: ArtifactKind): HostExportFormat[] {
  return kind === 'doc' ? ['docx', 'pdf'] : ['pdf']
}

export type KindExportFormat = 'markdown' | 'html'

/** A title as a file name that every platform accepts. */
export const exportFileName = (title: string) =>
  title
    // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 80) || 'artifact'

/**
 * What a Doc exports on the device, made from the Markdown its version keeps: Markdown and HTML. A Page exports through
 * interactiveExport, and the files only the host can make come from hostExportFormats.
 */
export function kindExports(
  document: InteractiveDocument,
  theme?: Record<string, string>,
): { format: KindExportFormat; file: ExportedFile }[] {
  if (document.reference.kind !== 'doc') return []
  const name = exportFileName(document.reference.title)
  const markdown = document.files?.find((file) => file.path === DOC_SOURCE_FILE)?.content
  return [
    ...(markdown === undefined
      ? []
      : [{ format: 'markdown' as const, file: { name: `${name}.md`, content: markdown, mimeType: 'text/markdown' } }]),
    {
      format: 'html' as const,
      file: {
        name: `${name}.html`,
        content: interactiveExport(document, null, true, theme).html,
        mimeType: 'text/html',
      },
    },
  ]
}
