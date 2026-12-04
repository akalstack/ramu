// Ramu 1 kept eight artifact kinds; Ramu 2 keeps a Page (HTML) and a Doc (Markdown). Each stored version of another
// kind is converted once, when the database is upgraded, so an old artifact opens as one of the two.
import type { DatabaseSync } from 'node:sqlite'
import { DOC_SOURCE_FILE, type ArtifactCollection } from '@ramu/shared/artifacts'
import type { InteractiveFile, InteractiveReference } from '@ramu/shared/interactive'
import { resolveInteractiveKit } from './kit'

type StoredReference = Omit<InteractiveReference, 'kind'> & { kind?: string }

const escapeAttribute = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * A v1 card drew its records with the app's own controls, which Ramu 2 no longer has. As a Page it lists each
 * collection's records with a form to add one, through the same records bridge, so what the person kept stays usable.
 */
export function cardRecordsPage(records: Record<string, ArtifactCollection>): string {
  const capabilities = escapeAttribute(JSON.stringify({ records }))
  const collections = JSON.stringify(
    Object.fromEntries(Object.entries(records).map(([name, collection]) => [name, collection.fields])),
  ).replace(/</g, '\\u003c')
  return resolveInteractiveKit(`<meta name="ramu-capabilities" content='${capabilities}'>
<link rel="stylesheet" href="ramu:kit">
<div class="stack" id="collections"></div>
<script>
const collections = ${collections}
const root = document.getElementById('collections')
const cell = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node }
async function draw(name, fields, section) {
  const list = section.querySelector('tbody')
  const rows = await ramuContent.records.list(name, { sort: { field: 'createdAt', direction: 'desc' }, limit: 500 })
  list.replaceChildren(...rows.map((record) => {
    const row = document.createElement('tr')
    for (const field of Object.keys(fields)) row.append(cell('td', record.data[field] == null ? '' : String(record.data[field])))
    return row
  }))
}
for (const [name, fields] of Object.entries(collections)) {
  const section = document.createElement('section')
  section.className = 'stack'
  section.append(cell('h2', name))
  const form = document.createElement('form')
  form.className = 'row'
  for (const [field, type] of Object.entries(fields)) {
    const label = cell('label', field)
    label.className = 'field'
    const input = document.createElement('input')
    input.name = field
    const base = String(type).replace('?', '')
    input.type = base === 'number' ? 'number' : base === 'date' ? 'date' : base === 'boolean' ? 'checkbox' : 'text'
    if (base === 'number') input.step = 'any'
    input.required = !String(type).endsWith('?') && base !== 'boolean'
    label.append(input)
    form.append(label)
  }
  const add = cell('button', 'Add')
  add.className = 'btn'
  add.dataset.variant = 'primary'
  form.append(add)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = {}
    for (const [field, type] of Object.entries(fields)) {
      const input = form.elements.namedItem(field)
      const base = String(type).replace('?', '')
      if (base === 'boolean') data[field] = input.checked
      else if (input.value !== '') data[field] = base === 'number' ? Number(input.value) : input.value
    }
    await ramuContent.records.add(name, data)
    form.reset()
    await draw(name, fields, section)
  })
  const table = document.createElement('table')
  table.className = 'table'
  const head = document.createElement('tr')
  for (const field of Object.keys(fields)) head.append(cell('th', field))
  table.append(document.createElement('thead'), document.createElement('tbody'))
  table.tHead.append(head)
  section.append(form, table)
  root.append(section)
  void draw(name, fields, section)
}
</script>`)
}

/**
 * One stored version as Ramu 2 reads it, or null when it needs no change. A Mermaid diagram becomes a Doc holding its
 * one Mermaid block; a card becomes a Page over its records; every other kind is a Page of the HTML it was drawn as.
 */
export function convertV1Version(row: {
  reference: string
  html: string
  files: string | null
}): { reference: string; html: string; files: string | null } | null {
  const reference = JSON.parse(row.reference) as StoredReference
  const kind = reference.kind
  if (kind === undefined || kind === 'doc') return null
  const files = row.files ? (JSON.parse(row.files) as InteractiveFile[]) : []
  const { kind: _kind, files: paths, ...rest } = reference
  // An app's files are its page's own sources.
  if (kind === 'app') return { reference: JSON.stringify({ ...rest, files: paths }), html: row.html, files: row.files }
  const mermaid = kind === 'diagram' ? files.find((file) => file.path === 'diagram.mmd')?.content : undefined
  if (mermaid !== undefined) {
    const markdown = `\`\`\`mermaid\n${mermaid.trim()}\n\`\`\`\n`
    return {
      reference: JSON.stringify({ ...rest, kind: 'doc', files: [DOC_SOURCE_FILE] }),
      html: row.html,
      files: JSON.stringify([{ path: DOC_SOURCE_FILE, content: markdown }]),
    }
  }
  const manifest = kind === 'card' ? files.find((file) => file.path === 'ramu.json')?.content : undefined
  const records = manifest
    ? (JSON.parse(manifest) as { records?: Record<string, ArtifactCollection> }).records
    : undefined
  return {
    reference: JSON.stringify(rest),
    html: records && Object.keys(records).length ? cardRecordsPage(records) : row.html,
    files: null,
  }
}

/** Capabilities and grants Ramu 2 dropped: an artifact's own schedules, triggers, webhook and home-screen widget. */
const RETIRED_CAPABILITIES = ['schedules', 'triggers', 'webhook', 'widget']

/** A capability declaration without what Ramu 2 dropped, or null when it had none of it or does not parse. */
function withoutRetired(json: string): string | null {
  try {
    const declared = JSON.parse(json) as Record<string, unknown>
    if (!declared || typeof declared !== 'object' || !RETIRED_CAPABILITIES.some((name) => name in declared)) return null
    for (const name of RETIRED_CAPABILITIES) delete declared[name]
    return JSON.stringify(declared)
  } catch {
    return null
  }
}

const META = /(<meta\s+name=["']ramu-capabilities["']\s+content=)(?:"([^"]*)"|'([^']*)')(\s*\/?>)/i
const decodeAttribute = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

/** A page's HTML with its ramu-capabilities tag declaring only what Ramu 2 keeps. */
function htmlWithoutRetired(html: string): string {
  const tag = META.exec(html)
  const next = tag ? withoutRetired(decodeAttribute(tag[2] ?? tag[3] ?? '')) : null
  return next === null
    ? html
    : html.replace(META, (_m, open: string, _d, _s, close: string) => `${open}'${escapeAttribute(next)}'${close}`)
}

/**
 * A v1 page that declared schedules, triggers, a webhook or a widget would no longer validate, and so would lose the
 * records and grants it does keep; its declaration is rewritten without them, in its HTML and in its ramu.json.
 */
export function stripRetiredCapabilities(row: { html: string; files: string | null }): {
  html: string
  files: string | null
} {
  const files = row.files
    ? JSON.stringify(
        (JSON.parse(row.files) as InteractiveFile[]).map((file) =>
          file.path === 'ramu.json'
            ? { ...file, content: withoutRetired(file.content) ?? file.content }
            : file.path.endsWith('.html')
              ? { ...file, content: htmlWithoutRetired(file.content) }
              : file,
        ),
      )
    : null
  return { html: htmlWithoutRetired(row.html), files }
}

/** Converts every stored artifact and thread document of a v1 kind, and drops what Ramu 2 no longer keeps for them. */
export function convertV1Artifacts(db: DatabaseSync) {
  const tables = [
    { table: 'artifact_versions', id: 'artifact_id' },
    { table: 'interactive_versions', id: 'id' },
  ]
  for (const { table, id } of tables) {
    const rows = db
      .prepare(
        `SELECT ${id} AS id, version, reference, html, files FROM ${table} WHERE json_extract(reference, '$.kind') IS NOT NULL AND json_extract(reference, '$.kind') != 'doc'`,
      )
      .all() as { id: string; version: number; reference: string; html: string; files: string | null }[]
    const update = db.prepare(`UPDATE ${table} SET reference=?, html=?, files=? WHERE ${id}=? AND version=?`)
    for (const row of rows) {
      const converted = convertV1Version(row)
      if (converted) update.run(converted.reference, converted.html, converted.files, row.id, row.version)
    }
    const declaring = db
      .prepare(
        `SELECT ${id} AS id, version, html, files FROM ${table} WHERE (html LIKE '%ramu-capabilities%' OR files LIKE '%ramu-capabilities%' OR files LIKE '%ramu.json%')`,
      )
      .all() as { id: string; version: number; html: string; files: string | null }[]
    const rewrite = db.prepare(`UPDATE ${table} SET html=?, files=? WHERE ${id}=? AND version=?`)
    for (const row of declaring) {
      const next = stripRetiredCapabilities(row)
      if (next.html !== row.html || next.files !== row.files) rewrite.run(next.html, next.files, row.id, row.version)
    }
  }
  db.exec(
    `UPDATE artifacts SET kind = COALESCE((SELECT json_extract(v.reference, '$.kind') FROM artifact_versions v WHERE v.artifact_id = artifacts.id AND v.version = artifacts.current_version), 'page')`,
  )
  const artifacts = db.prepare('SELECT id, data FROM artifacts').all() as { id: string; data: string }[]
  const write = db.prepare('UPDATE artifacts SET data=? WHERE id=?')
  for (const artifact of artifacts) {
    const data = JSON.parse(artifact.data) as {
      capabilities?: Record<string, unknown>
      grants?: Record<string, unknown>
    }
    const retired = RETIRED_CAPABILITIES.filter(
      (name) => name in (data.capabilities ?? {}) || name in (data.grants ?? {}),
    )
    if (!retired.length) continue
    for (const name of retired) {
      delete data.capabilities?.[name]
      delete data.grants?.[name]
    }
    write.run(JSON.stringify(data), artifact.id)
  }
  // Which design was the design system, each artifact's schedule marks, dashboards' watched figures and their data
  // source grants had no reader left.
  db.exec(
    "DELETE FROM app_state WHERE key IN ('design-system', 'artifact-schedule-marks', 'dashboard-watch') OR key LIKE 'design-system:%' OR key LIKE 'artifact-services:%'",
  )
  // Files the host made only for the kinds that went: PowerPoint, slide images, videos and pictures.
  db.exec("DELETE FROM interactive_exports WHERE format NOT IN ('pdf', 'docx')")
}
