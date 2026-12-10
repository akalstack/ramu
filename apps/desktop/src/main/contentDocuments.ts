import { randomUUID } from 'node:crypto'
import { INTERACTIVE_CSP } from '@ramu/shared/interactive'
/**
 * The largest document mounted: a game's 50 MB of assets, or a 100 MB model in the 3D viewer, as base64 inside the
 * page.
 */
export const MAX_CONTENT_DOCUMENT = 140_000_000

/** An artifact's id as a host name, so each artifact has an origin of its own. */
const ORIGIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * Capability-free document origins, independent of the workspace's script policy. An artifact keeps one origin across
 * openings, so its own localStorage, IndexedDB and other browser storage last; anything else gets a throwaway one.
 */
export class ContentDocuments {
  private entries = new Map<string, string>()
  mount(html: unknown, origin?: unknown): string {
    if (typeof html !== 'string' || Buffer.byteLength(html) > MAX_CONTENT_DOCUMENT)
      throw new Error('Invalid interactive document')
    if (this.entries.size >= 4) throw new Error('Too many open interactive documents')
    const host = typeof origin === 'string' && ORIGIN.test(origin.toLowerCase()) ? origin.toLowerCase() : randomUUID()
    const url = `ramu-content://${host}/${randomUUID()}`
    this.entries.set(url, html)
    return url
  }
  has(url: string) {
    return this.entries.has(url)
  }
  release(url: unknown) {
    if (typeof url === 'string') this.entries.delete(url)
  }
  clear() {
    this.entries.clear()
  }
  response(url: string): Response {
    const html = this.entries.get(url)
    return new Response(html ?? 'Document closed', {
      status: html === undefined ? 404 : 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        // Same-origin is the document's own ramu-content origin, never the app's, so it adds storage and nothing else.
        'Content-Security-Policy': `${INTERACTIVE_CSP}; sandbox allow-scripts allow-same-origin`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }
}
