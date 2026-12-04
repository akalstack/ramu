// A `ramu://connector/install` link from getramu.dev can arrive before Settings is open; the source waits here until the
// Connectors page takes it and opens the review.
import { parseInstallLink } from '@ramu/shared/connectors'

let pending: { source: string; index: string | null } | null = null

/** Keeps the link's source for the Connectors page; returns false for a link that is not an install link. */
export function receiveConnectorLink(link: string): boolean {
  const parsed = parseInstallLink(link)
  if (!parsed) return false
  pending = parsed
  return true
}

export function takePendingConnectorSource(): { source: string; index: string | null } | null {
  const link = pending
  pending = null
  return link
}
