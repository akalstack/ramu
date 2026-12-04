import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { openDb } from '../src/db'
import { pageCapabilitiesOf } from '../src/interactive/capabilities'
import { stripRetiredCapabilities } from '../src/interactive/v1Artifacts'
import { createV1Profile } from './fixtures/v1Profile'

const ledger = { spent: { fields: { amount: 'number' as const } } }

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A profile the last 1.x release wrote, holding one artifact of each given v1 kind. */
function v1Profile(artifacts: { id: string; kind: string; files?: { path: string; content: string }[] }[]) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-v1-'))
  dirs.push(dir)
  const path = join(dir, 'ramu.db')
  const raw = createV1Profile(path)
  raw.exec('PRAGMA foreign_keys = OFF')
  for (const { id, kind, files } of artifacts) {
    const data = {
      title: id,
      icon: '📄',
      projectId: null,
      sessionId: 's',
      capabilities: {
        schedules: [{ run: 'r', every: 'daily' }],
        widget: { title: 'W', collection: 'c', kind: 'number' },
      },
      grants: { schedules: true, records: true },
    }
    raw
      .prepare('INSERT INTO artifacts(id,kind,data,current_version,created_at,changed_at) VALUES(?,?,?,1,0,0)')
      .run(id, kind, JSON.stringify(data))
    const reference = { id, version: 1, sessionId: 's', title: id, network: { resources: [], connect: [] }, kind }
    raw
      .prepare('INSERT INTO artifact_versions(artifact_id,version,reference,html,preview,files) VALUES(?,1,?,?,NULL,?)')
      .run(id, JSON.stringify(reference), `<p>${kind}</p>`, files ? JSON.stringify(files) : null)
    raw
      .prepare(
        "INSERT INTO interactive_versions(id,version,session_id,request_id,request_signature,reference,html,files) VALUES(?,1,'s',?,'x',?,?,?)",
      )
      .run(id, id, JSON.stringify(reference), `<p>${kind}</p>`, files ? JSON.stringify(files) : null)
  }
  raw.exec("INSERT INTO app_state(key,value) VALUES('design-system','\"d\"'),('artifact-schedule-marks','{}')")
  raw.exec("INSERT INTO interactive_exports VALUES('deck',1,'pptx','d','Deck.pptx','x',X'00',0)")
  raw.exec("INSERT INTO interactive_exports VALUES('note',1,'pdf','d','Note.pdf','x',X'00',0)")
  raw.close()
  return openDb(path)
}

const version = (db: DatabaseSync, id: string) => {
  const row = db.prepare('SELECT reference, html, files FROM artifact_versions WHERE artifact_id=?').get(id) as {
    reference: string
    html: string
    files: string | null
  }
  return { reference: JSON.parse(row.reference), html: row.html, files: row.files ? JSON.parse(row.files) : null }
}

it('opens every v1 artifact as a Page or a Doc', () => {
  const db = v1Profile([
    { id: 'app', kind: 'app', files: [{ path: 'index.html', content: '<p>app</p>' }] },
    { id: 'note', kind: 'doc', files: [{ path: 'document.md', content: '# Plan' }] },
    { id: 'flow', kind: 'diagram', files: [{ path: 'diagram.mmd', content: 'flowchart LR\n  A-->B\n' }] },
    { id: 'drawn', kind: 'diagram', files: [{ path: 'diagram.svg', content: '<svg/>' }] },
    { id: 'deck', kind: 'slides', files: [{ path: 'slides.json', content: '{"slides":[]}' }] },
    { id: 'board', kind: 'dashboard', files: [{ path: 'dashboard.json', content: '{}' }] },
    {
      id: 'expenses',
      kind: 'card',
      files: [
        { path: 'card.json', content: '{}' },
        { path: 'ramu.json', content: JSON.stringify({ records: { spent: { fields: { amount: 'number' } } } }) },
      ],
    },
  ])
  const kinds = Object.fromEntries(
    (db.prepare('SELECT id, kind FROM artifacts').all() as { id: string; kind: string }[]).map((row) => [
      row.id,
      row.kind,
    ]),
  )
  expect(kinds).toEqual({
    app: 'page',
    note: 'doc',
    flow: 'doc',
    drawn: 'page',
    deck: 'page',
    board: 'page',
    expenses: 'page',
  })
  // A Mermaid diagram is a Doc with its Mermaid block, and still shows its drawing until it is edited.
  const flow = version(db, 'flow')
  expect(flow.reference.kind).toBe('doc')
  expect(flow.files).toEqual([{ path: 'document.md', content: '```mermaid\nflowchart LR\n  A-->B\n```\n' }])
  expect(flow.html).toBe('<p>diagram</p>')
  // A deck is a Page of the HTML it was drawn as, with no v1 source left to misread as page code.
  const deck = version(db, 'deck')
  expect(deck.reference.kind).toBeUndefined()
  expect(deck.html).toBe('<p>slides</p>')
  expect(deck.files).toBeNull()
  expect(version(db, 'note').files).toEqual([{ path: 'document.md', content: '# Plan' }])
  expect(version(db, 'app').files).toEqual([{ path: 'index.html', content: '<p>app</p>' }])
  // A card is a Page that still declares and shows the records it kept.
  const card = version(db, 'expenses')
  expect(pageCapabilitiesOf({ html: card.html })).toEqual({ records: { spent: { fields: { amount: 'number' } } } })
  expect(card.html).toContain('ramuContent.records.list(name')
  // A thread's own copy of the document is converted the same way.
  const thread = db.prepare("SELECT reference FROM interactive_versions WHERE id='flow'").get() as { reference: string }
  expect(JSON.parse(thread.reference).kind).toBe('doc')
  db.close()
})

it('drops the schedules, widget, design system and exports that went with the v1 kinds', () => {
  const db = v1Profile([{ id: 'deck', kind: 'slides' }])
  const data = JSON.parse((db.prepare("SELECT data FROM artifacts WHERE id='deck'").get() as { data: string }).data)
  expect(data.capabilities).toEqual({})
  expect(data.grants).toEqual({ records: true })
  expect(db.prepare('SELECT key FROM app_state').all()).toEqual([])
  expect(db.prepare('SELECT format FROM interactive_exports').all()).toEqual([{ format: 'pdf' }])
  db.close()
})

it('keeps a v1 page’s records when its declaration also named schedules, triggers or a widget', () => {
  const declared = { records: ledger, ai: { purpose: 'Reads entries' }, schedules: [{ run: 'r', every: 'daily' }] }
  const html = `<meta name="ramu-capabilities" content='${JSON.stringify(declared)}'><p>Ledger</p>`
  expect(() => pageCapabilitiesOf({ html })).toThrow('no schedules of its own')
  const page = stripRetiredCapabilities({ html, files: null })
  expect(pageCapabilitiesOf({ html: page.html })).toEqual({ records: ledger, ai: { purpose: 'Reads entries' } })
  expect(page.html).toContain('<p>Ledger</p>')
  const files = [{ path: 'ramu.json', content: JSON.stringify({ records: ledger, widget: { title: 'W' } }) }]
  const project = stripRetiredCapabilities({ html: '<p>x</p>', files: JSON.stringify(files) })
  expect(pageCapabilitiesOf({ files: JSON.parse(project.files!) })).toEqual({ records: ledger })
})
