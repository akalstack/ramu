import { createHash } from 'node:crypto'
import type { Page } from 'playwright-core'
import { DOC_SOURCE_FILE, artifactKind } from '@ramu/shared/artifacts'
import { interactiveCsp, interactiveHtml, type InteractiveDocument } from '@ramu/shared/interactive'
import {
  exportFileName,
  hostExportFormats,
  type ExportedFile,
  type HostExportFormat,
} from '@ramu/shared/interactiveExport'
import type { Db } from '../db'
import { ensureInteractiveBrowser } from './browser'
import { writeDocx } from './docx'

/** An export travels to the device in one message; past this it would not fit. */
const EXPORT_MAX_BYTES = 10_000_000
/** Kept exports across every artifact; the oldest go first. */
const KEPT_EXPORTS = 40

const MIME: Record<HostExportFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

function docOf(document: InteractiveDocument): string {
  const source = document.files?.find((file) => file.path === DOC_SOURCE_FILE)?.content
  if (source === undefined)
    throw new Error('This doc version has no Markdown source. Ask the agent to publish it again.')
  return source
}

/**
 * Opens a version's exact HTML in the sandboxed browser with nothing reachable: its own bytes are served and every
 * other request is refused, so an export never reaches the network. Light mode, as on paper.
 */
async function withPage<T>(
  document: InteractiveDocument,
  viewport: { width: number; height: number },
  scale: number,
  work: (page: Page) => Promise<T>,
  limitMs = 90_000,
): Promise<T> {
  const executablePath = await ensureInteractiveBrowser()
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true, timeout: 10_000 })
  const timer = setTimeout(() => void browser.close().catch(() => {}), limitMs)
  try {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: scale,
      serviceWorkers: 'block',
      acceptDownloads: false,
      reducedMotion: 'reduce',
      colorScheme: 'light',
    })
    const source = interactiveHtml(document.html, 'export', null, undefined, document.reference.network)
    await context.route('**/*', (route) =>
      route.request().isNavigationRequest() && route.request().url() === 'https://ramu-content.invalid/'
        ? route.fulfill({
            body: source,
            contentType: 'text/html',
            headers: {
              'Content-Security-Policy': `${interactiveCsp(document.reference.network)}; sandbox allow-scripts allow-same-origin`,
            },
          })
        : route.abort('blockedbyclient'),
    )
    await context.routeWebSocket('**/*', (socket) => socket.close())
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    page.on('dialog', (dialog) => void dialog.dismiss())
    await page.goto('https://ramu-content.invalid/', { waitUntil: 'load', timeout: 20_000 })
    // An app draws after load; a moment lets its first frame settle before it is printed.
    await page.evaluate('document.fonts.ready.then(()=>new Promise(r=>setTimeout(r,300)))')
    return await work(page)
  } catch (error) {
    throw new Error('Could not make this export in the host’s browser. Try again.', { cause: error })
  } finally {
    clearTimeout(timer)
    await browser.close().catch(() => {})
  }
}

/** Every version printed on A4 as the reader sees it. */
function printPdf(document: InteractiveDocument): Promise<Buffer> {
  return withPage(document, { width: 900, height: 900 }, 1, (page) =>
    page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
    }),
  )
}

/**
 * Files the host makes from a version: PDF for both kinds, and Word for a doc. Each is kept with the version it was made
 * from, so asking again for the same version returns it at once.
 */
export class ArtifactExports {
  /** One export at a time: each starts its own browser. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly db: Db,
    /** Tests replace the browser that prints a PDF. */
    private readonly pdf: (document: InteractiveDocument) => Promise<Buffer> = printPdf,
  ) {}

  async make(document: InteractiveDocument, format: HostExportFormat): Promise<ExportedFile> {
    const kind = artifactKind(document.reference.kind)
    if (!hostExportFormats(kind).includes(format)) throw new Error(`This ${kind} does not export as ${format}.`)
    const { id, version } = document.reference
    const digest = createHash('sha256')
      .update(document.html)
      .update(JSON.stringify(document.files ?? null))
      .digest('hex')
    const name = `${exportFileName(document.reference.title)}.${format}`
    const mime = MIME[format]
    const kept = this.db
      .prepare('SELECT data FROM interactive_exports WHERE id=? AND version=? AND format=? AND digest=?')
      .get(id, version, format, digest) as { data: Uint8Array } | undefined
    const file = (bytes: Uint8Array): ExportedFile => ({
      name,
      mimeType: mime,
      content: Buffer.from(bytes).toString('base64'),
      encoding: 'base64',
    })
    if (kept) return file(kept.data)
    const made = this.queue.then(() =>
      format === 'docx'
        ? writeDocx(
            docOf(document),
            document.reference.title,
            (document.files ?? []).filter((candidate) => candidate.encoding === 'base64'),
          )
        : this.pdf(document),
    )
    this.queue = made.catch(() => {})
    const bytes = await made
    if (bytes.byteLength > EXPORT_MAX_BYTES)
      throw new Error('This export is larger than 10 MB. Use fewer or smaller images, or split it.')
    this.db
      .prepare(
        'INSERT OR REPLACE INTO interactive_exports(id,version,format,digest,name,mime,data,created_at) VALUES(?,?,?,?,?,?,?,?)',
      )
      .run(id, version, format, digest, name, mime, bytes, Date.now())
    this.db
      .prepare(
        'DELETE FROM interactive_exports WHERE rowid NOT IN (SELECT rowid FROM interactive_exports ORDER BY created_at DESC LIMIT ?)',
      )
      .run(KEPT_EXPORTS)
    return file(bytes)
  }
}
