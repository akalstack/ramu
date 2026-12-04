// The connector manifest's JSON Schema, written at build time from the zod schema Ramu validates with, so an editor
// checks a manifest exactly as `ramu connector check` does. Its address stays /schema/plugin.json, which manifests name.
import { connectorJsonSchema } from '../../../../../packages/shared/src/connectors'

export function GET() {
  return new Response(`${JSON.stringify(connectorJsonSchema(), null, 2)}\n`, {
    headers: { 'Content-Type': 'application/schema+json' },
  })
}
