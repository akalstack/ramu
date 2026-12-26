// This host serves no page of its own: one that arrived through a tunnel could be changed by whoever carries it, and
// would then read everything. A browser that opens the host's public address is sent to the published page instead, which
// speaks to this host only inside the sealed channel (docs/security-model.md, Ramu in a browser).
import type { IncomingMessage, ServerResponse } from 'node:http'

/** Answers `/` at the host's public address. False when the request is for something else or no page is offered. */
export function sendToBrowserPage(
  req: IncomingMessage,
  res: ServerResponse,
  { page, address }: { page: string | undefined; address: string | undefined },
): boolean {
  if (!page || req.method !== 'GET' || (req.url ?? '').split('?')[0] !== '/' || !address?.startsWith('https://'))
    return false
  // The address goes after `#`, which the browser does not send to the page's server. It names no code and no key: those
  // come only from the host's own screen.
  res
    .writeHead(302, {
      Location: `${page}/pair#${new URLSearchParams({ url: address })}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    })
    .end()
  return true
}
