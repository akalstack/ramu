import { afterEach, expect, it, vi } from 'vitest'
import { testFolders } from './fixtures/artifactFolders'
import { openDb, type Db } from '../src/db'
import { InteractiveStore, type InteractiveInput } from '../src/interactive/store'
import { PageStore } from '../src/interactive/pages'
import { cleanSvg } from '../src/interactive/svg'
import { renderDoc } from '../src/interactive/doc'

const databases: Db[] = []
afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})
const previewer = vi.fn(async (_html: string) => ({
  screenshot: 'data:image/png;base64,AA==',
  height: 400,
  checks: [],
  errors: [] as string[],
}))

function setup() {
  const db = openDb(':memory:')
  databases.push(db)
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','P',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','T','current','idle',0); INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at) VALUES('s','t','codex','/tmp','idle',0)",
  )
  const interactive = new InteractiveStore(db, testFolders(), vi.fn(), previewer)
  return { interactive, pages: new PageStore(db, interactive) }
}
const doc = (source: string): InteractiveInput => ({
  kind: 'doc',
  source,
  title: 'Launch plan',
  summary: 'The plan',
  checks: [],
})

it('publishes a doc drawn from Markdown, with anchors, tables and its Mermaid blocks, and keeps its source', async () => {
  const { interactive, pages } = setup()
  const markdown =
    '## Goals\n\nSee [risks](#risks) <script>alert(1)</script>\n\n| Step | Owner |\n| --- | --- |\n| Ship | Ana |\n\n```mermaid\nflowchart LR\n  A[Plan] --> B[Ship]\n```\n\n## Risks\n\nNone.\n'
  const preview = await interactive.preview('s', doc(markdown))
  expect(preview.errors).toEqual([])
  const html = previewer.mock.calls.at(-1)![0]
  expect(html).toContain('<h2 id="goals">Goals</h2>')
  expect(html).toContain('<table class="table">')
  expect(html).toContain('pele-flowchart')
  expect(html).not.toContain('<script>')
  expect(html).not.toContain('language-mermaid')
  const reference = interactive.publish('s', preview.id, 'r1')
  expect(reference).toMatchObject({ kind: 'doc', files: ['document.md'], network: { resources: [], connect: [] } })
  const kept = await pages.keep('s', reference.id, { title: 'Launch plan' })
  expect(kept.kind).toBe('doc')
  expect(pages.document(kept.id).files).toEqual([{ path: 'document.md', content: markdown }])
  // Duplicate starts another from the same Markdown, as a doc of its own.
  const copy = await pages.duplicate(kept.id)
  expect(copy).toMatchObject({ kind: 'doc', title: 'Launch plan copy', version: 1, duplicatedFrom: kept.id })
  expect(pages.document(copy.id).files).toEqual([{ path: 'document.md', content: markdown }])
})

it('fails a doc preview when a heading cannot be reached', async () => {
  const { interactive } = setup()
  const preview = await interactive.preview('s', doc('## Risks\n\ntext\n\n## Risks\n\n##\n\n[gone](#missing)\n'))
  expect(preview.errors).toEqual([
    'Two headings share the anchor #risks ("Risks"). Give one a different name.',
    'Heading 3 is empty. Give it text or remove it.',
    'The link to #missing has no heading or note to go to.',
  ])
  expect(() => interactive.publish('s', preview.id, 'r1')).toThrow(/Fix preview errors/)
})

it('keeps only drawing elements and plain attributes in SVG', () => {
  expect(
    cleanSvg(
      '<?xml version="1.0"?><svg viewBox="0 0 10 10"><a href="https://example.com"><rect/></a><use href="#dot"/><style>g > rect { fill: red }</style><rect style="fill:url(https://example.com/x.png)"/><circle fill="url(#g)" r="2"/>A &amp; B</svg>',
    ),
  ).toEqual({
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><use href="#dot"/><style>g &gt; rect { fill: red }</style><rect/><circle fill="url(#g)" r="2"/>A &amp; B</svg>',
    removed: ['<a> elements', 'style values that load from elsewhere'],
  })
  expect(() => cleanSvg('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>')).toThrow('Remove the <!DOCTYPE>')
  expect(() => cleanSvg('<svg><g></svg>')).toThrow('The SVG closes </svg> where <g> is open.')
  expect(() => cleanSvg('<svg/><svg/>')).toThrow('Put everything inside one <svg> element.')
})

it('saves the person’s own edit of a doc as a new version, and refuses one made on an older version', async () => {
  const { interactive, pages } = setup()
  const preview = await interactive.preview('s', doc('## Goals\n\nShip sync.\n'))
  const kept = await pages.keep('s', interactive.publish('s', preview.id, 'r1').id, { title: 'Launch plan' })
  const drawn = await renderDoc('## Goals\n\nShip sync on Friday.\n')
  const edited = await pages.saveEdit(kept.id, 1, drawn)
  expect(edited.version).toBe(2)
  const document = pages.document(kept.id)
  expect(document.reference.changes).toBe('Edited by you')
  expect(document.files).toEqual([{ path: 'document.md', content: '## Goals\n\nShip sync on Friday.\n' }])
  await expect(pages.saveEdit(kept.id, 1, drawn)).rejects.toThrow('it is now at v2')
})

it('marks an edit with the device it was made on', async () => {
  const { registerArtifactHandlers } = await import('../src/ipc/handlers/artifacts')
  const { interactive, pages } = setup()
  const preview = await interactive.preview('s', doc('## Goals\n\nShip sync.\n'))
  const kept = await pages.keep('s', interactive.publish('s', preview.id, 'r1').id, { title: 'Launch plan' })
  let caller: string | undefined = 'Ayu’s iPhone'
  const methods = registerArtifactHandlers({
    pages,
    pageAi: {},
    activity: { run: () => {} },
    host: { callerName: () => caller },
  } as never)
  await methods['artifacts.editSource']!.run(kept.id, 1, '## Goals\n\nShip sync on Friday.\n')
  expect(pages.document(kept.id).reference.changes).toBe('Edited by you on Ayu’s iPhone')
  caller = undefined
  await methods['artifacts.editSource']!.run(kept.id, 2, '## Goals\n\nShip sync on Monday.\n')
  expect(pages.document(kept.id).reference.changes).toBe('Edited by you')
  // The typed text is drawn on the host with no model turn, Mermaid blocks included.
  await methods['artifacts.editSource']!.run(kept.id, 3, '## Goals\n\n```mermaid\nflowchart LR\n  A-->B\n```\n')
  expect(pages.document(kept.id).html).toContain('pele-flowchart')
  await expect(Promise.resolve().then(() => methods['artifacts.editSource']!.run(kept.id, 4, '  '))).rejects.toThrow(
    'Write the doc as Markdown',
  )
})

it('refuses to type into a page, whose code changes only by asking', async () => {
  const { registerArtifactHandlers } = await import('../src/ipc/handlers/artifacts')
  const { interactive, pages } = setup()
  const preview = await interactive.preview('s', { title: 'Tracker', summary: 'S', html: '<p>Tracker</p>', checks: [] })
  const kept = await pages.keep('s', interactive.publish('s', preview.id, 'r1').id)
  const methods = registerArtifactHandlers({ pages, pageAi: {}, activity: { run: () => {} }, host: {} } as never)
  await expect(
    Promise.resolve().then(() => methods['artifacts.editSource']!.run(kept.id, 1, '# Tracker')),
  ).rejects.toThrow('Only a doc is edited by typing')
  expect(pages.get(kept.id).version).toBe(1)
  expect(methods['artifacts.widget']).toBeUndefined()
  expect(methods['artifacts.liveSync']).toBeUndefined()
})

it('merges an edit made from an earlier version on another device, and refuses one that changed the same lines', async () => {
  const { registerArtifactHandlers } = await import('../src/ipc/handlers/artifacts')
  const { interactive, pages } = setup()
  const preview = await interactive.preview('s', doc('## Goals\n\nShip sync.\n\n## Owner\n\nAyu\n'))
  const kept = await pages.keep('s', interactive.publish('s', preview.id, 'r1').id, { title: 'Launch plan' })
  let caller = 'Ayu’s iPhone'
  const methods = registerArtifactHandlers({
    pages,
    pageAi: {},
    activity: { run: () => {} },
    host: { callerName: () => caller },
  } as never)
  // The phone saves first; the desktop's edit started from v1 too and changed another line.
  await methods['artifacts.editSource']!.run(kept.id, 1, '## Goals\n\nShip sync on Friday.\n\n## Owner\n\nAyu\n')
  caller = 'MacBook'
  const merged = (await methods['artifacts.editSource']!.run(
    kept.id,
    1,
    '## Goals\n\nShip sync.\n\n## Owner\n\nAyu and Bo\n',
  )) as { version: number }
  expect(merged.version).toBe(3)
  const document = pages.document(kept.id)
  expect(document.files?.[0]?.content).toBe('## Goals\n\nShip sync on Friday.\n\n## Owner\n\nAyu and Bo\n')
  expect(document.reference.changes).toBe('Edited by you on MacBook, merged with v2')
  await expect(
    methods['artifacts.editSource']!.run(kept.id, 1, '## Goals\n\nShip sync on Monday.\n\n## Owner\n\nAyu\n'),
  ).rejects.toThrow('in the same lines you changed')
})

it('lets the person an editing link names edit the text, merged and marked with their name, and no other link', async () => {
  const { registerArtifactHandlers } = await import('../src/ipc/handlers/artifacts')
  const { interactive, pages } = setup()
  const preview = await interactive.preview('s', doc('## Goals\n\nShip sync.\n'))
  const kept = await pages.keep('s', interactive.publish('s', preview.id, 'r1').id, { title: 'Launch plan' })
  const methods = registerArtifactHandlers({
    pages,
    pageAi: {},
    activity: { run: () => {} },
    host: { callerName: () => 'MacBook' },
  } as never)
  const editing = (await methods['artifacts.share']!.run(kept.id, false, 'Bo')) as { token: string; editor?: string }
  expect(editing.editor).toBe('Bo')
  const reading = (await methods['artifacts.share']!.run(kept.id, false)) as { token: string }
  await methods['artifacts.shareEditSource']!.run(editing.token, 1, '## Goals\n\nShip sync on Friday.\n')
  expect(pages.document(kept.id).reference.changes).toBe('Edited by Bo')
  await expect(
    Promise.resolve().then(() => methods['artifacts.shareEditSource']!.run(reading.token, 2, 'x')),
  ).rejects.toThrow('does not allow editing')
  pages.revokeShare(editing.token)
  await expect(
    Promise.resolve().then(() => methods['artifacts.shareEditSource']!.run(editing.token, 2, 'y')),
  ).rejects.toThrow('expired or was revoked')
})

it('draws a doc’s own images from its files and keeps them with the version', async () => {
  // A 1 × 1 PNG.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const drawn = await renderDoc('![Chart](./images/q3%20chart.png) ![Logo](https://example.com/a.png)\n', [
    { path: 'images/q3 chart.png', content: png, encoding: 'base64' },
  ])
  expect(drawn.problems).toEqual([])
  expect(drawn.html).toContain(`src="data:image/png;base64,${png}"`)
  expect(drawn.html).toContain('src="https://example.com/a.png"')
  expect(drawn.files.map((file) => file.path)).toEqual(['document.md', 'images/q3 chart.png'])
  // A picture the doc shows but does not carry, or a file that is not a picture, fails the preview.
  const missing = await renderDoc('![Chart](chart.png)\n', [{ path: 'notes.txt', content: 'hi' }])
  expect(missing.problems).toEqual([
    "notes.txt is not a PNG or JPEG sent with encoding base64. A doc's files are its images.",
    'The doc shows chart.png, which is not among the images in files. Send it as a PNG or JPEG with encoding base64.',
  ])
})
