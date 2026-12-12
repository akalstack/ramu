// `ramu.json` format v1, pinned for files that name it. v1 is the current format, so this is the same generated schema
// as the unversioned address; a breaking format change moves the unversioned one on and keeps this one.
import {
  PROJECT_CONFIG_SCHEMA_V1_URL,
  projectConfigJsonSchema,
} from '../../../../../../packages/shared/src/projectConfig'

export function GET() {
  return new Response(`${JSON.stringify(projectConfigJsonSchema(PROJECT_CONFIG_SCHEMA_V1_URL), null, 2)}\n`, {
    headers: { 'Content-Type': 'application/schema+json' },
  })
}
