// The plugin manifest's JSON Schema at the address manifests name in `$schema`, written at build time from the zod
// schema Ramu validates manifests with, so an editor checks a manifest exactly as Ramu reads it.
import { pluginJsonSchema } from '../../../../../packages/shared/src/plugins.ts'

export function GET() {
  return new Response(`${JSON.stringify(pluginJsonSchema(), null, 2)}\n`, {
    headers: { 'Content-Type': 'application/schema+json' },
  })
}
