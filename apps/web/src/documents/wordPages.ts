import { parseAsync, renderDocument } from 'docx-preview'

/**
 * The page a Word file is drawn in: a frame that runs no scripts, under a policy that lets nothing load but the pictures
 * and fonts inside the file. The file's own styles stay in the frame, away from the app's.
 */
export const WORD_FRAME = `<!doctype html><html lang=""><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'"><style>
html{background:transparent;scrollbar-color:transparent transparent}
html[data-bars]{scrollbar-color:rgb(128 128 128/.5) transparent}
body{margin:0;outline:none}
.docx-wrapper{background:transparent!important;padding:12px 16px 72px!important}
.docx-wrapper>section.docx{margin:0 auto 12px!important;overflow:hidden}
</style></head><body tabindex="0"></body></html>`

/** Word's usual bullets, kept as places in the Symbol and Wingdings fonts, and the characters that look like them. */
const BULLETS: Record<string, string> = {
  '\uf0b7': '•',
  '\uf0a7': '▪',
  '\uf0a8': '◻',
  '\uf0d8': '➢',
  '\uf0fc': '✓',
  '\uf076': '❖',
  '\uf071': '❑',
  '\uf02d': '–',
}

/** The nodes of a Word file's pages and their styles, not yet in any page. `file` comes from `safeWordFile`. */
export async function wordPages(file: Uint8Array): Promise<Node[]> {
  const options = {
    className: 'docx',
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: false,
    // The window's policy draws `data:` pictures and refuses `blob:` ones.
    useBase64URL: true,
    // Web pages kept inside a file are not opened.
    renderAltChunks: false,
    renderComments: false,
    renderChanges: false,
  }
  const nodes = await renderDocument(await parseAsync(new Blob([file as BlobPart]), options), options)
  for (const node of nodes)
    if (node.nodeName === 'STYLE' && /[\uf000-\uf0ff]/.test(node.textContent ?? ''))
      node.textContent = node.textContent!.replace(/[\uf000-\uf0ff]/g, (character) => BULLETS[character] ?? '•')
  return nodes
}

/** Where a click on a link in the file goes: a place in the file, a web or mail address, or nowhere. */
export function wordLink(href: string | null): { place: string } | { url: string } | null {
  if (!href) return null
  if (href.startsWith('#')) return { place: href.slice(1) }
  return /^(https?:\/\/|mailto:)/i.test(href) ? { url: href } : null
}
