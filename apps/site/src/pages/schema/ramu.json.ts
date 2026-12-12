// The JSON Schema `ramu.json` files name in `$schema`, always the latest format, written at build time from the zod
// schema Ramu reads them with, so an editor checks a file exactly as Ramu reads it.
import { projectConfigJsonSchema } from '../../../../../packages/shared/src/projectConfig'

export function GET() {
  return new Response(`${JSON.stringify(projectConfigJsonSchema(), null, 2)}\n`, {
    headers: { 'Content-Type': 'application/schema+json' },
  })
}
