import { randomBytes, randomUUID } from 'node:crypto'
import type { Db } from '../db'
import type { Page } from '@ramu/shared/paging'
import { pageOf, readCursor } from '../paging'
import type { InteractiveDocument, InteractiveFile, InteractiveReference, JsonValue } from '@ramu/shared/interactive'
import { interactiveOrigin, readInteractiveState } from '@ramu/shared/interactive'
import {
  ARTIFACT_LIMITS,
  PINNED_LIMIT,
  artifactKind,
  summaryStats,
  type ArtifactKind,
  declaredCapabilities,
  migrateRecord,
  pendingGrants,
  recordProblem,
  type ArtifactCapabilities,
  type ArtifactError,
  type ArtifactGrants,
  type ArtifactInfo,
  type ArtifactRecord,
  type ArtifactRecordQuery,
  type ArtifactRun,
  type ArtifactShare,
  type ArtifactStat,
  type ArtifactSummary,
  type ArtifactState,
  type ArtifactUsage,
  type ArtifactVersion,
} from '@ramu/shared/artifacts'
import { pageCapabilitiesOf } from './capabilities'
import type { InteractiveStore } from './store'

/** What a page row keeps beside its columns. */
interface PageData {
  title: string
  icon: string
  projectId: string | null
  sessionId: string
  capabilities: ArtifactCapabilities
  grants: ArtifactGrants
  lastError?: ArtifactError
  grewInto?: ArtifactInfo['grewInto']
  published?: ArtifactInfo['published']
  duplicatedFrom?: string
  usage?: ArtifactUsage
  /** When the person set a picture as its app icon; the picture is the `app-icon` row of artifact_files. */
  appIcon?: number
  summary?: ArtifactSummary
}
/** `pinned` is 0 for an artifact that is not pinned, else its place in the Pinned row: the highest comes first. */
interface PageRow {
  id: string
  kind: string
  data: string
  current_version: number
  pinned: number
  created_at: number
  changed_at: number
}

/** How old a pinned card's time may get before the same numbers are written again, so it still says when it was read. */
const SUMMARY_STALE_MS = 10 * 60_000
const today = () => new Date().toISOString().slice(0, 10)
/** The artifact_files id of the picture an artifact's installed app shows. */
const APP_ICON = 'app-icon'
const clipTitle = (title: string) => title.trim().slice(0, 160) || 'Artifact'
/** One emoji, or the default page mark. */
export const pageIcon = (icon: string | undefined) => {
  const value = [...(icon?.trim() ?? '')].slice(0, 2).join('')
  return value && !/[\w<>"'`]/.test(value) ? value : '📄'
}

/**
 * Pages are interactive documents the host owns instead of a thread: one id, a title and icon, versions published from
 * any thread, state shared by every device, and records, runs and grants of their own.
 */
/** What a share link allows, from its stored data. */
const shareData = (data: string): Pick<ArtifactShare, 'canAdd' | 'editor'> => {
  const parsed = JSON.parse(data) as { canAdd?: boolean; editor?: unknown }
  return {
    canAdd: !!parsed.canAdd,
    ...(typeof parsed.editor === 'string' && parsed.editor ? { editor: parsed.editor } : {}),
  }
}

/** Those made in some threads' conversations, by the threads' ids as JSON. */
const OF_THREADS =
  "json_extract(data, '$.sessionId') IN (SELECT id FROM agent_sessions WHERE task_id IN (SELECT value FROM json_each(?)))"

export class PageStore {
  constructor(
    private readonly db: Db,
    private readonly interactive: InteractiveStore,
    private readonly changed: (artifactId: string, run?: ArtifactRun) => void = () => {},
  ) {}

  private row(id: string): PageRow {
    const row = this.db.prepare('SELECT * FROM artifacts WHERE id=?').get(id) as PageRow | undefined
    if (!row) throw new Error('Artifact not found. It may have been deleted.')
    return row
  }
  private info(row: PageRow): ArtifactInfo {
    const data = JSON.parse(row.data) as PageData
    return {
      id: row.id,
      kind: artifactKind(row.kind),
      title: data.title,
      icon: data.icon,
      projectId: data.projectId,
      pinned: !!row.pinned,
      version: row.current_version,
      createdAt: row.created_at,
      changedAt: row.changed_at,
      sessionId: data.sessionId,
      capabilities: data.capabilities,
      grants: data.grants,
      pendingGrants: pendingGrants(data.capabilities, data.grants),
      ...(data.lastError ? { lastError: data.lastError } : {}),
      ...(data.grewInto ? { grewInto: data.grewInto } : {}),
      ...(data.published ? { published: data.published } : {}),
      ...(data.duplicatedFrom ? { duplicatedFrom: data.duplicatedFrom } : {}),
      ...(data.appIcon ? { appIcon: data.appIcon } : {}),
      ...(row.pinned && data.summary ? { summary: data.summary } : {}),
    }
  }
  /** The artifact's own folder, a Git repository a thread builds its next version in. */
  folder(id: string): string {
    this.row(id)
    return this.interactive.folders.path(id)
  }
  /**
   * Commits a version into the artifact's folder and keeps the commit with it, so each version is a commit. A version
   * built in a folder commits that folder; any other commits the files it keeps.
   */
  private async commit(
    id: string,
    version: { reference: InteractiveReference; html: string; files: string | null },
    from: { staged?: string | null; restore?: number } = {},
  ) {
    const files = version.files
      ? (JSON.parse(version.files) as InteractiveFile[])
      : [{ path: 'index.html', content: version.html }]
    const commit = await this.interactive.folders.commit(
      id,
      version.reference.version,
      from.staged ? { staged: from.staged } : { files, ...(from.restore ? { restore: from.restore } : {}) },
      version.reference.changes ?? version.reference.title,
    )
    this.db
      .prepare('UPDATE artifact_versions SET reference=? WHERE artifact_id=? AND version=?')
      .run(JSON.stringify({ ...version.reference, commit }), id, version.reference.version)
  }
  /**
   * A new page's folder is committed after its rows, since Git cannot run inside the SQLite transaction. When the
   * commit fails the page goes too, as if it had never been made.
   */
  private async commitNew(id: string, commit: () => Promise<void>) {
    try {
      await commit()
    } catch (error) {
      this.db.prepare('DELETE FROM artifacts WHERE id=?').run(id)
      await this.interactive.folders.remove(id).catch(() => undefined)
      throw error
    }
  }
  private data(id: string): PageData {
    return JSON.parse(this.row(id).data) as PageData
  }
  private write(id: string, update: (data: PageData) => PageData, touch = true) {
    const next = update(this.data(id))
    this.db
      .prepare(`UPDATE artifacts SET data=?${touch ? ', changed_at=?' : ''} WHERE id=?`)
      .run(...(touch ? [JSON.stringify(next), Date.now(), id] : [JSON.stringify(next), id]))
    this.changed(id)
  }

  list(): ArtifactInfo[] {
    return (
      this.db
        .prepare('SELECT * FROM artifacts ORDER BY pinned > 0 DESC, changed_at DESC LIMIT 500')
        .all() as unknown as PageRow[]
    ).map((row) => this.info(row))
  }
  /**
   * Artifacts a page at a time in the list's order (pinned first, then newest), with the list's search and kind filter
   * applied here so each page holds only what the reader asked for. `kinds` are every kind the host has, for the filter.
   */
  page(
    filter: { query?: string; kind?: ArtifactKind; pinned?: boolean; threads?: readonly string[] },
    cursor: string | null,
    limit: number,
  ): Page<ArtifactInfo> & { kinds: ArtifactKind[] } {
    const after = readCursor(cursor, 3)
    const where: string[] = []
    const values: (string | number)[] = []
    const query = filter.query?.trim().toLowerCase()
    if (query) {
      where.push("instr(lower(json_extract(data, '$.title')), ?) > 0")
      values.push(query)
    }
    if (filter.kind) {
      where.push('kind = ?')
      values.push(filter.kind)
    }
    if (filter.pinned) where.push('pinned > 0')
    if (filter.threads) {
      where.push(OF_THREADS)
      values.push(JSON.stringify(filter.threads))
    }
    if (after) {
      where.push('((pinned > 0) < ? OR ((pinned > 0) = ? AND (changed_at < ? OR (changed_at = ? AND id > ?))))')
      const [pinned, changed, id] = [Number(after[0]), Number(after[1]), after[2]!]
      values.push(pinned, pinned, changed, changed, id)
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM artifacts ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY pinned > 0 DESC, changed_at DESC, id LIMIT ?`,
      )
      .all(...values, limit + 1) as unknown as PageRow[]
    const kinds = (this.db.prepare('SELECT DISTINCT kind FROM artifacts').all() as { kind: string }[]).map((row) =>
      artifactKind(row.kind),
    )
    return {
      ...pageOf(
        rows,
        limit,
        (row) => [row.pinned ? 1 : 0, row.changed_at, row.id],
        (row) => this.info(row),
      ),
      kinds: [...new Set(kinds)],
    }
  }
  /** How many artifacts these threads made, how many of those are pinned, and their kinds. */
  countOf(threads: readonly string[]): { total: number; pinned: number; kinds: ArtifactKind[] } {
    const rows = this.db
      .prepare(
        `SELECT kind, count(*) AS total, sum(pinned > 0) AS pinned FROM artifacts WHERE ${OF_THREADS} GROUP BY kind`,
      )
      .all(JSON.stringify(threads)) as { kind: string; total: number; pinned: number }[]
    const sum = (key: 'total' | 'pinned') => rows.reduce((all, row) => all + row[key], 0)
    return {
      total: sum('total'),
      pinned: sum('pinned'),
      kinds: [...new Set(rows.map((row) => artifactKind(row.kind)))],
    }
  }
  get(id: string): ArtifactInfo {
    return this.info(this.row(id))
  }
  /** Whether a page exists, without throwing; thread cards ask this to show a deleted page. */
  has(id: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM artifacts WHERE id=?').get(id)
  }

  /** Capabilities a document declares, read from its sources; previews call this so a bad declaration fails early. */
  capabilitiesOf(id: string, version: number): ArtifactCapabilities {
    const document = this.document(id, version)
    return pageCapabilitiesOf({ html: document.files ? undefined : document.html, files: document.files })
  }

  /**
   * Keeps a thread's document as a page. Its versions so far become the page's, so Versions shows its whole history;
   * the thread card keeps working and points at the page from then on.
   */
  async keep(
    sessionId: string,
    contentId: string,
    options: {
      title?: string
      icon?: string
      projectId?: string | null
      /** The preview the latest version was published from, whose staged folder its commit holds. */
      previewId?: string
    } = {},
  ): Promise<ArtifactInfo> {
    if (this.has(contentId)) return this.get(contentId)
    const latest = this.interactive.latest(sessionId, contentId)
    const versions = this.db
      .prepare('SELECT version,reference,html,preview,files FROM interactive_versions WHERE id=? ORDER BY version')
      .all(contentId) as {
      version: number
      reference: string
      html: string
      preview: string | null
      files: string | null
    }[]
    const capabilities = this.declared(latest.id, latest.version, versions.at(-1)!)
    const now = Date.now()
    const data: PageData = {
      title: clipTitle(options.title ?? latest.title),
      icon: pageIcon(options.icon),
      projectId: options.projectId ?? null,
      sessionId,
      capabilities,
      grants: {},
    }
    const commits: Parameters<PageStore['commit']>[] = []
    this.db.exec('SAVEPOINT keep_page')
    try {
      this.db
        .prepare(
          'INSERT INTO artifacts(id,kind,data,current_version,pinned,created_at,changed_at) VALUES(?,?,?,?,0,?,?)',
        )
        .run(contentId, latest.kind ?? 'page', JSON.stringify(data), latest.version, now, now)
      for (const version of versions) {
        const reference = { ...(JSON.parse(version.reference) as InteractiveReference), artifactId: contentId }
        this.db
          .prepare(
            'INSERT INTO artifact_versions(artifact_id,version,reference,html,preview,files) VALUES(?,?,?,?,?,?)',
          )
          .run(contentId, version.version, JSON.stringify(reference), version.html, version.preview, version.files)
        const staged =
          version === versions.at(-1) && options.previewId ? this.interactive.folders.staged(options.previewId) : null
        commits.push([contentId, { reference, html: version.html, files: version.files }, { staged }])
      }
      this.db.exec('RELEASE keep_page')
    } catch (error) {
      this.db.exec('ROLLBACK TO keep_page; RELEASE keep_page')
      throw error
    }
    await this.commitNew(contentId, async () => {
      for (const args of commits) await this.commit(...args)
    })
    this.changed(contentId)
    return this.get(contentId)
  }
  private declared(_id: string, _version: number, row: { html: string; files: string | null }): ArtifactCapabilities {
    const files = row.files ? (JSON.parse(row.files) as InteractiveDocument['files']) : undefined
    try {
      return pageCapabilitiesOf(files ? { files } : { html: row.html })
    } catch {
      return {}
    }
  }

  /**
   * A version published from a thread with this page as its target; runs inside the publication's transaction. Its
   * folder is committed once the transaction is over; the promise settles then, and a commit that fails is logged
   * rather than undoing a version that is already saved.
   */
  addVersion(
    artifactId: string,
    published: {
      reference: InteractiveReference
      html: string
      preview: string | null
      files: string | null
      staged?: string | null
    },
    restore?: number,
  ): Promise<void> {
    const capabilities = this.declared(artifactId, published.reference.version, published)
    this.migrate(artifactId, capabilities, false)
    this.db
      .prepare('INSERT INTO artifact_versions(artifact_id,version,reference,html,preview,files) VALUES(?,?,?,?,?,?)')
      .run(
        artifactId,
        published.reference.version,
        JSON.stringify(published.reference),
        published.html,
        published.preview,
        published.files,
      )
    this.db
      .prepare('UPDATE artifacts SET kind=?, current_version=?, changed_at=? WHERE id=?')
      .run(published.reference.kind ?? 'page', published.reference.version, Date.now(), artifactId)
    this.write(artifactId, (data) => ({
      ...data,
      sessionId: published.reference.sessionId,
      capabilities,
      // A version that asks for more shows the grant sheet again for what is new; what it no longer asks for is dropped.
      grants: Object.fromEntries(
        Object.entries(data.grants).filter(
          ([name]) => name in capabilities || (name === 'records' && capabilities.records),
        ),
      ) as ArtifactGrants,
      lastError: undefined,
    }))
    // The lock behind the folder starts the commit on a later tick, after the caller's transaction has ended.
    return this.commit(artifactId, published, { staged: published.staged, restore }).catch((error: unknown) =>
      console.error(
        `Artifact ${artifactId} v${published.reference.version} was saved, but its folder was not committed:`,
        error,
      ),
    )
  }

  /**
   * Moves records to a new version's schema. A dry run reports what would not fit; a real one rewrites them. Records
   * of collections the new version drops are kept, unread, so restoring the old version brings them back.
   */
  migrate(
    artifactId: string,
    capabilities: ArtifactCapabilities,
    dryRun: boolean,
  ): { moved: number; problems: string[] } {
    const problems: string[] = []
    let moved = 0
    for (const [collection, schema] of Object.entries(capabilities.records ?? {})) {
      const rows = this.db
        .prepare('SELECT id,data FROM artifact_records WHERE artifact_id=? AND collection=?')
        .all(artifactId, collection) as { id: string; data: string }[]
      for (const row of rows) {
        const before = JSON.parse(row.data) as Record<string, JsonValue>
        const next = migrateRecord(schema, before)
        if (next.problem) {
          if (problems.length < 5) problems.push(`${collection} ${row.id}: ${next.problem}`)
          continue
        }
        if (JSON.stringify(next.data) === row.data) continue
        moved++
        if (!dryRun)
          this.db
            .prepare('UPDATE artifact_records SET data=?, updated_at=? WHERE artifact_id=? AND collection=? AND id=?')
            .run(JSON.stringify(next.data), Date.now(), artifactId, collection, row.id)
      }
    }
    if (problems.length && !dryRun)
      throw new Error(
        `Existing records do not fit the new schema: ${problems.join('; ')}. Declare a migrate rule (from or default) for these fields.`,
      )
    return { moved, problems }
  }

  versions(artifactId: string): ArtifactVersion[] {
    this.row(artifactId)
    return (
      this.db
        .prepare(
          'SELECT v.reference, v.preview, m.wide FROM artifact_versions v LEFT JOIN interactive_media m ON m.id=v.artifact_id AND m.version=v.version WHERE v.artifact_id=? ORDER BY v.version DESC LIMIT 100',
        )
        .all(artifactId) as { reference: string; preview: string | null; wide: string | null }[]
    ).map((row) => ({ reference: JSON.parse(row.reference), preview: row.preview, wide: row.wide }))
  }
  document(artifactId: string, version?: number): InteractiveDocument {
    const target = version ?? this.row(artifactId).current_version
    const row = this.db
      .prepare('SELECT reference,html,preview,files FROM artifact_versions WHERE artifact_id=? AND version=?')
      .get(artifactId, target) as
      { reference: string; html: string; preview: string | null; files: string | null } | undefined
    if (!row) throw new Error('Artifact version not found')
    return {
      reference: JSON.parse(row.reference),
      html: row.html,
      preview: row.preview,
      ...(row.files ? { files: JSON.parse(row.files) } : {}),
    }
  }

  update(id: string, patch: { title?: string; icon?: string; pinned?: boolean; projectId?: string | null }) {
    if (patch.pinned !== undefined) this.pin(id, patch.pinned)
    this.write(
      id,
      (data) => ({
        ...data,
        ...(patch.title !== undefined ? { title: clipTitle(patch.title) } : {}),
        ...(patch.icon !== undefined ? { icon: pageIcon(patch.icon) } : {}),
        ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
      }),
      patch.pinned === undefined,
    )
    return this.get(id)
  }
  /** Pinned artifacts in the Pinned row's order. */
  pinned(): ArtifactInfo[] {
    return (
      this.db
        .prepare('SELECT * FROM artifacts WHERE pinned > 0 ORDER BY pinned DESC, changed_at DESC')
        .all() as unknown as PageRow[]
    ).map((row) => this.info(row))
  }
  /** Pins an artifact first in the row, refusing a pin past the limit; unpinning drops what its card showed. */
  private pin(id: string, on: boolean) {
    const row = this.row(id)
    if (!on) {
      if (!row.pinned) return
      this.db.prepare('UPDATE artifacts SET pinned=0 WHERE id=?').run(id)
      this.write(id, ({ summary: _summary, ...data }) => data, false)
      return
    }
    if (row.pinned) return
    const { count, top } = this.db
      .prepare('SELECT COUNT(*) AS count, COALESCE(MAX(pinned), 0) AS top FROM artifacts WHERE pinned > 0')
      .get() as { count: number; top: number }
    if (count >= PINNED_LIMIT) throw new Error(`At most ${PINNED_LIMIT} artifacts can be pinned. Unpin one first.`)
    this.db.prepare('UPDATE artifacts SET pinned=? WHERE id=?').run(top + 1, id)
  }
  /** Puts pinned artifacts in the order given, first to last; any left out keep their place after them. */
  reorderPinned(ids: string[]): ArtifactInfo[] {
    const current = this.pinned().map((page) => page.id)
    const order = [...ids.filter((id) => current.includes(id)), ...current.filter((id) => !ids.includes(id))]
    const set = this.db.prepare('UPDATE artifacts SET pinned=? WHERE id=?')
    order.forEach((id, index) => set.run(order.length - index, id))
    if (order.length) this.changed(order[0]!)
    return this.pinned()
  }
  /**
   * Keeps what a pinned page's stat tiles show, for its card on every device: only the tiles its summary names, and
   * only when they changed or the card's time is getting old, so a page refreshing every minute rarely writes.
   */
  saveSummary(artifactId: string, stats: ArtifactStat[], now = Date.now()) {
    const row = this.row(artifactId)
    if (!row.pinned) return
    const data = this.data(artifactId)
    const shown = summaryStats(data.capabilities, stats)
    if (
      JSON.stringify(shown) === JSON.stringify(data.summary?.stats ?? null) &&
      now - (data.summary?.at ?? 0) < SUMMARY_STALE_MS
    )
      return
    this.write(artifactId, (current) => ({ ...current, summary: { stats: shown, at: now } }), false)
  }
  /** The person's action only: records, files, runs and shares go with it; thread cards say the page was deleted. */
  async delete(id: string) {
    this.row(id)
    this.db.prepare('DELETE FROM artifacts WHERE id=?').run(id)
    this.changed(id)
    await this.interactive.folders.remove(id)
  }

  /** Restores an older version as the newest, with the same tested bytes. */
  async restoreVersion(artifactId: string, version: number): Promise<ArtifactInfo> {
    const source = this.document(artifactId, version)
    const current = this.row(artifactId).current_version
    if (current === version) return this.get(artifactId)
    const reference: InteractiveReference = {
      ...source.reference,
      version: current + 1,
      createdAt: Date.now(),
      changes: `Restored v${version}`,
      restoredFrom: version,
      artifactId,
    }
    let committed: Promise<void>
    this.db.exec('SAVEPOINT restore_page')
    try {
      committed = this.addVersion(
        artifactId,
        {
          reference,
          html: source.html,
          preview: source.preview,
          files: source.files ? JSON.stringify(source.files) : null,
        },
        version,
      )
      this.db.exec('RELEASE restore_page')
    } catch (error) {
      this.db.exec('ROLLBACK TO restore_page; RELEASE restore_page')
      throw error
    }
    await committed
    return this.get(artifactId)
  }

  /**
   * A version the person wrote themselves, drawn from what they edited, on top of `base`. When another version arrived
   * since `base` the edit is refused rather than merged, so neither side's words are lost silently.
   */
  async saveEdit(
    artifactId: string,
    base: number,
    drawn: { html: string; files: InteractiveFile[] },
    changes = 'Edited by you',
  ): Promise<ArtifactInfo> {
    const current = this.row(artifactId).current_version
    if (current !== base)
      throw new Error(
        `This changed while you were editing: it is now at v${current}. Copy your text, reopen it to see v${current}, and edit that.`,
      )
    const latest = this.document(artifactId, current)
    const reference: InteractiveReference = {
      ...latest.reference,
      version: current + 1,
      createdAt: Date.now(),
      changes,
      artifactId,
    }
    delete reference.restoredFrom
    let committed: Promise<void>
    this.db.exec('SAVEPOINT edit_page')
    try {
      committed = this.addVersion(artifactId, {
        reference,
        html: drawn.html,
        preview: null,
        files: JSON.stringify(drawn.files),
      })
      this.db.exec('RELEASE edit_page')
    } catch (error) {
      this.db.exec('ROLLBACK TO edit_page; RELEASE edit_page')
      throw error
    }
    await committed
    return this.get(artifactId)
  }

  /** A copy with the same code and capabilities and none of the records, state, grants or history. */
  async duplicate(artifactId: string, title?: string): Promise<ArtifactInfo> {
    const source = this.get(artifactId)
    const document = this.document(artifactId)
    const id = randomUUID()
    const now = Date.now()
    const data: PageData = {
      title: clipTitle(title ?? `${source.title} copy`),
      icon: source.icon,
      projectId: source.projectId,
      sessionId: source.sessionId,
      capabilities: source.capabilities,
      grants: {},
      duplicatedFrom: artifactId,
    }
    const reference: InteractiveReference = {
      ...document.reference,
      id,
      version: 1,
      artifactId: id,
      createdAt: now,
      changes: undefined,
    }
    const files = document.files ? JSON.stringify(document.files) : null
    this.db.exec('SAVEPOINT duplicate_page')
    try {
      this.db
        .prepare(
          'INSERT INTO artifacts(id,kind,data,current_version,pinned,created_at,changed_at) VALUES(?,?,?,1,0,?,?)',
        )
        .run(id, source.kind, JSON.stringify(data), now, now)
      this.db
        .prepare('INSERT INTO artifact_versions(artifact_id,version,reference,html,preview,files) VALUES(?,1,?,?,?,?)')
        .run(id, JSON.stringify(reference), document.html, document.preview, files)
      this.db.exec('RELEASE duplicate_page')
    } catch (error) {
      this.db.exec('ROLLBACK TO duplicate_page; RELEASE duplicate_page')
      throw error
    }
    await this.commitNew(id, async () => {
      // The copy starts from the folder as it is, sources and build, with a history of its own.
      const commit = await this.interactive.folders.copy(artifactId, id, `Copy of ${source.title}`)
      if (commit)
        this.db
          .prepare('UPDATE artifact_versions SET reference=? WHERE artifact_id=? AND version=1')
          .run(JSON.stringify({ ...reference, commit }), id)
      else await this.commit(id, { reference, html: document.html, files })
    })
    this.changed(id)
    return this.get(id)
  }

  /**
   * A copy of a page another host shared: its code, capabilities and screenshot as a new page here, with none of its
   * records, values, grants or history. The bytes still run only in the sandboxed frame, and every capability asks again.
   */
  async importPage(document: InteractiveDocument, from: { title: string; icon: string }): Promise<ArtifactInfo> {
    const id = randomUUID()
    const now = Date.now()
    const network = {
      resources: document.reference.network.resources.map(interactiveOrigin).slice(0, 12),
      connect: document.reference.network.connect.map(interactiveOrigin).slice(0, 12),
    }
    const files = document.files ? JSON.stringify(document.files) : null
    const capabilities = this.declared(id, 1, { html: document.html, files })
    // The kind comes from another host's answer, so only a kind this build knows is kept.
    const kind = artifactKind(document.reference.kind)
    const reference: InteractiveReference = {
      id,
      version: 1,
      sessionId: '',
      title: clipTitle(from.title),
      summary: document.reference.summary.slice(0, 3000),
      digest: document.reference.digest.slice(0, 128),
      createdAt: now,
      checked: false,
      network,
      artifactId: id,
      ...(document.reference.files ? { files: document.reference.files.slice(0, 60) } : {}),
      ...(kind === 'doc' ? { kind } : {}),
    }
    const data: PageData = {
      title: clipTitle(from.title),
      icon: pageIcon(from.icon),
      projectId: null,
      sessionId: '',
      capabilities,
      grants: {},
    }
    this.db.exec('SAVEPOINT import_page')
    try {
      this.db
        .prepare(
          'INSERT INTO artifacts(id,kind,data,current_version,pinned,created_at,changed_at) VALUES(?,?,?,1,0,?,?)',
        )
        .run(id, reference.kind ?? 'page', JSON.stringify(data), now, now)
      this.db
        .prepare('INSERT INTO artifact_versions(artifact_id,version,reference,html,preview,files) VALUES(?,1,?,?,?,?)')
        .run(id, JSON.stringify(reference), document.html, document.preview, files)
      this.db.exec('RELEASE import_page')
    } catch (error) {
      this.db.exec('ROLLBACK TO import_page; RELEASE import_page')
      throw error
    }
    await this.commitNew(id, () => this.commit(id, { reference, html: document.html, files }))
    this.changed(id)
    return this.get(id)
  }

  // Shared state

  state(artifactId: string): ArtifactState {
    this.row(artifactId)
    const row = this.db.prepare('SELECT state,revision FROM artifact_state WHERE artifact_id=?').get(artifactId) as
      { state: string; revision: number } | undefined
    return row
      ? { state: readInteractiveState(JSON.parse(row.state)), revision: row.revision }
      : { state: null, revision: 0 }
  }
  /**
   * Last write wins, but only over the revision the device read: a device that missed another device's change gets
   * the newer state back instead of overwriting it.
   */
  saveState(artifactId: string, value: unknown, revision: number): ArtifactState & { accepted: boolean } {
    const current = this.state(artifactId)
    if (current.revision !== revision) return { ...current, accepted: false }
    const state = value === null ? null : readInteractiveState(value)
    if (value !== null && !state) throw new Error('Artifact state is too large or malformed.')
    const next = current.revision + 1
    this.db
      .prepare(
        'INSERT INTO artifact_state(artifact_id,state,revision,updated_at) VALUES(?,?,?,?) ON CONFLICT(artifact_id) DO UPDATE SET state=excluded.state, revision=excluded.revision, updated_at=excluded.updated_at',
      )
      .run(artifactId, JSON.stringify(state), next, Date.now())
    this.changed(artifactId)
    return { state, revision: next, accepted: true }
  }

  // Grants and usage

  grant(artifactId: string, grants: ArtifactGrants): ArtifactInfo {
    // Only what the page declares can be allowed; anything else in the request is ignored.
    const declared = new Set<string>(declaredCapabilities(this.data(artifactId).capabilities))
    grants = Object.fromEntries(Object.entries(grants).filter(([name]) => declared.has(name))) as ArtifactGrants
    this.write(
      artifactId,
      (data) => {
        const next: ArtifactGrants = { ...data.grants, ...grants }
        if (next.ai) next.ai = { ...next.ai, daily: Math.min(ARTIFACT_LIMITS.aiDaily, Math.max(1, next.ai.daily)) }
        return { ...data, grants: next }
      },
      false,
    )
    return this.get(artifactId)
  }
  /** Refuses a capability the page did not declare or the person did not allow, in words the page can show. */
  requireGrant(artifactId: string, name: keyof ArtifactGrants): ArtifactInfo {
    const page = this.get(artifactId)
    const declared =
      name === 'records'
        ? !!page.capabilities.records
        : (page.capabilities as Record<string, unknown>)[name] !== undefined
    if (!declared) throw new Error(`This artifact did not declare ${name}.`)
    if (!page.grants[name])
      throw new Error(`This artifact is not allowed to use ${name}. Allow it in Artifact settings.`)
    return page
  }
  usage(artifactId: string): ArtifactUsage {
    const usage = this.data(artifactId).usage
    return usage?.day === today() ? usage : { day: today(), ai: 0, notify: 0 }
  }
  /** Counts one use against the day's limit, or refuses when the limit is reached. */
  spend(artifactId: string, kind: 'ai' | 'notify') {
    const page = this.get(artifactId)
    const usage = this.usage(artifactId)
    const limit =
      kind === 'ai'
        ? page.grants.ai
          ? page.grants.ai.daily
          : 0
        : Math.min(ARTIFACT_LIMITS.notifyDaily, page.capabilities.notify?.daily ?? ARTIFACT_LIMITS.notifyDaily)
    if (usage[kind] >= limit)
      throw new Error(
        kind === 'ai'
          ? `This artifact reached its ${limit} model requests for today. Raise the limit in Artifact settings.`
          : 'This artifact has sent all its notifications for today.',
      )
    this.write(artifactId, (data) => ({ ...data, usage: { ...usage, [kind]: usage[kind] + 1 } }), false)
  }

  // Records

  private collection(artifactId: string, name: string) {
    const page = this.requireGrant(artifactId, 'records')
    const schema = page.capabilities.records?.[name]
    if (!schema) throw new Error(`This artifact has no collection named ${name}.`)
    return schema
  }
  private bytes(artifactId: string): number {
    const records = this.db
      .prepare('SELECT COALESCE(SUM(LENGTH(data)),0) AS n, COUNT(*) AS c FROM artifact_records WHERE artifact_id=?')
      .get(artifactId) as { n: number; c: number }
    const files = this.db
      .prepare('SELECT COALESCE(SUM(LENGTH(data)),0) AS n FROM artifact_files WHERE artifact_id=? AND id<>?')
      .get(artifactId, APP_ICON) as { n: number }
    return records.n + files.n
  }
  private count(artifactId: string): number {
    return (
      this.db.prepare('SELECT COUNT(*) AS n FROM artifact_records WHERE artifact_id=?').get(artifactId) as { n: number }
    ).n
  }
  records(artifactId: string, collection: string, query: ArtifactRecordQuery = {}): ArtifactRecord[] {
    this.collection(artifactId, collection)
    const rows = this.db
      .prepare(
        'SELECT id,data,created_at,updated_at FROM artifact_records WHERE artifact_id=? AND collection=? ORDER BY created_at',
      )
      .all(artifactId, collection) as { id: string; data: string; created_at: number; updated_at: number }[]
    let list: ArtifactRecord[] = rows.map((row) => ({
      id: row.id,
      collection,
      data: JSON.parse(row.data),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }))
    const value = (record: ArtifactRecord, field: string): JsonValue | number =>
      field === 'createdAt' ? record.createdAt : field === 'id' ? record.id : (record.data[field] ?? null)
    const comparable = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v) ? Date.parse(v) : v)
    for (const condition of query.where ?? [])
      list = list.filter((record) => {
        const left = comparable(value(record, condition.field)) as string | number
        const right = comparable(condition.value) as string | number
        switch (condition.op) {
          case '=':
            return left === right
          case '!=':
            return left !== right
          case '>':
            return left > right
          case '>=':
            return left >= right
          case '<':
            return left < right
          case '<=':
            return left <= right
          case 'contains':
            return String(left ?? '')
              .toLowerCase()
              .includes(String(right ?? '').toLowerCase())
        }
      })
    if (query.range) {
      const field = query.range.field ?? 'createdAt'
      const from = query.range.from === undefined ? -Infinity : Number(comparable(query.range.from))
      const to = query.range.to === undefined ? Infinity : Number(comparable(query.range.to))
      list = list.filter((record) => {
        const at = Number(comparable(value(record, field)))
        return at >= from && at <= to
      })
    }
    if (query.sort) {
      const direction = query.sort.direction === 'desc' ? -1 : 1
      const field = query.sort.field
      list.sort((a, b) => {
        const x = comparable(value(a, field)) as string | number,
          y = comparable(value(b, field)) as string | number
        return x === y ? 0 : x > y ? direction : -direction
      })
    }
    return list.slice(0, Math.min(query.limit ?? 1000, 1000))
  }
  /** Sums a number field, by another field when given: totals by category, the month's spending. */
  sum(artifactId: string, collection: string, field: string, by?: string, query: ArtifactRecordQuery = {}) {
    const totals: Record<string, number> = {}
    for (const record of this.records(artifactId, collection, { ...query, limit: 1000 })) {
      const amount = record.data[field]
      if (typeof amount !== 'number') continue
      const key = by ? String(record.data[by] ?? '') : 'total'
      totals[key] = (totals[key] ?? 0) + amount
    }
    return totals
  }
  addRecord(
    artifactId: string,
    collection: string,
    data: Record<string, JsonValue>,
    options: { id?: string } = {},
  ): ArtifactRecord {
    const schema = this.collection(artifactId, collection)
    const problem = recordProblem(schema, data)
    if (problem) throw new Error(`Record not saved: ${problem}.`)
    const text = JSON.stringify(data)
    if (text.length > 100_000) throw new Error('Record not saved: it is larger than 100 KB.')
    if (this.count(artifactId) >= ARTIFACT_LIMITS.records)
      throw new Error('This artifact already keeps 10,000 records.')
    if (this.bytes(artifactId) + text.length > ARTIFACT_LIMITS.bytes)
      throw new Error('This artifact already keeps 20 MB of records.')
    const now = Date.now()
    const recordId = options.id ?? randomUUID()
    this.db
      .prepare('INSERT INTO artifact_records(artifact_id,collection,id,data,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(artifactId, collection, recordId, text, now, now)
    this.changed(artifactId)
    return { id: recordId, collection, data, createdAt: now, updatedAt: now }
  }
  record(artifactId: string, collection: string, id: string): ArtifactRecord | null {
    this.collection(artifactId, collection)
    const row = this.db
      .prepare('SELECT data,created_at,updated_at FROM artifact_records WHERE artifact_id=? AND collection=? AND id=?')
      .get(artifactId, collection, id) as { data: string; created_at: number; updated_at: number } | undefined
    return row
      ? { id, collection, data: JSON.parse(row.data), createdAt: row.created_at, updatedAt: row.updated_at }
      : null
  }
  updateRecord(artifactId: string, collection: string, id: string, patch: Record<string, JsonValue>): ArtifactRecord {
    const schema = this.collection(artifactId, collection)
    const current = this.record(artifactId, collection, id)
    if (!current) throw new Error('Record not found.')
    const data = Object.fromEntries(
      Object.entries({ ...current.data, ...patch }).filter(([, value]) => value !== null),
    ) as Record<string, JsonValue>
    const problem = recordProblem(schema, data)
    if (problem) throw new Error(`Record not saved: ${problem}.`)
    const now = Date.now()
    this.db
      .prepare('UPDATE artifact_records SET data=?, updated_at=? WHERE artifact_id=? AND collection=? AND id=?')
      .run(JSON.stringify(data), now, artifactId, collection, id)
    this.changed(artifactId)
    return { ...current, data, updatedAt: now }
  }
  deleteRecord(artifactId: string, collection: string, id: string): ArtifactRecord | null {
    const current = this.record(artifactId, collection, id)
    if (!current) return null
    this.db
      .prepare('DELETE FROM artifact_records WHERE artifact_id=? AND collection=? AND id=?')
      .run(artifactId, collection, id)
    this.changed(artifactId)
    return current
  }
  /** Puts a record back exactly as it was, for undoing a run. */
  putRecord(artifactId: string, record: ArtifactRecord) {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO artifact_records(artifact_id,collection,id,data,created_at,updated_at) VALUES(?,?,?,?,?,?)',
      )
      .run(artifactId, record.collection, record.id, JSON.stringify(record.data), record.createdAt, record.updatedAt)
  }
  /** Records as CSV per collection and one JSON document, for Export. */
  exportRecords(artifactId: string): { json: string; csv: Record<string, string> } {
    const page = this.get(artifactId)
    const all: Record<string, ArtifactRecord[]> = {}
    const csv: Record<string, string> = {}
    for (const [name, schema] of Object.entries(page.capabilities.records ?? {})) {
      const list = this.db
        .prepare(
          'SELECT id,data,created_at,updated_at FROM artifact_records WHERE artifact_id=? AND collection=? ORDER BY created_at',
        )
        .all(artifactId, name) as { id: string; data: string; created_at: number; updated_at: number }[]
      all[name] = list.map((row) => ({
        id: row.id,
        collection: name,
        data: JSON.parse(row.data),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }))
      const fields = Object.keys(schema.fields)
      const cell = (value: unknown) => {
        const text =
          value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
        return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
      }
      csv[name] = [
        ['id', ...fields].join(','),
        ...all[name]!.map((record) => [record.id, ...fields.map((field) => record.data[field])].map(cell).join(',')),
      ].join('\n')
    }
    return { json: JSON.stringify(all, null, 2), csv }
  }
  /** Adds rows from CSV with a header row; numbers and booleans follow the schema. Stops at the first bad row. */
  importCsv(artifactId: string, collection: string, text: string): { added: number } {
    const schema = this.collection(artifactId, collection)
    const rows = parseCsv(text)
    const header = rows.shift() ?? []
    let added = 0
    this.db.exec('SAVEPOINT import_records')
    try {
      for (const [index, row] of rows.entries()) {
        if (row.every((cell) => !cell.trim())) continue
        const data: Record<string, JsonValue> = {}
        header.forEach((name, column) => {
          const type = schema.fields[name]?.replace('?', '')
          const raw = row[column] ?? ''
          if (!type || raw === '') return
          data[name] = type === 'number' ? Number(raw) : type === 'boolean' ? raw.toLowerCase() === 'true' : raw
        })
        try {
          this.addRecord(artifactId, collection, data)
        } catch (error) {
          throw new Error(`Row ${index + 2}: ${(error as Error).message}`, { cause: error })
        }
        added++
      }
      this.db.exec('RELEASE import_records')
    } catch (error) {
      this.db.exec('ROLLBACK TO import_records; RELEASE import_records')
      throw error
    }
    return { added }
  }

  // Files the person chose (photos of receipts, labels)

  addFile(artifactId: string, dataUrl: string): string {
    this.requireGrant(artifactId, 'camera')
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!match) throw new Error('Only JPEG, PNG and WebP photos can be kept.')
    const bytes = Buffer.from(match[2]!, 'base64')
    if (bytes.length > ARTIFACT_LIMITS.file) throw new Error('That photo is larger than 2 MB after resizing.')
    if (this.bytes(artifactId) + bytes.length > ARTIFACT_LIMITS.bytes)
      throw new Error('This artifact already keeps 20 MB.')
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO artifact_files(artifact_id,id,mime,data,created_at) VALUES(?,?,?,?,?)')
      .run(artifactId, id, match[1]!, stripJpegMetadata(bytes, match[1]!), Date.now())
    return `ramu-file:${id}`
  }
  file(artifactId: string, ref: string): string {
    const id = ref.replace(/^ramu-file:/, '')
    // The app icon belongs to the launcher, not to the page's own files.
    if (id === APP_ICON) throw new Error('File not found.')
    const row = this.db
      .prepare('SELECT mime,data FROM artifact_files WHERE artifact_id=? AND id=?')
      .get(artifactId, id) as { mime: string; data: Uint8Array } | undefined
    if (!row) throw new Error('File not found.')
    return `data:${row.mime};base64,${Buffer.from(row.data).toString('base64')}`
  }

  // The picture its installed app shows instead of the emoji: the person's own choice, so it needs no grant and does
  // not count toward the files the artifact keeps.

  setAppIcon(artifactId: string, dataUrl: string | null): ArtifactInfo {
    this.row(artifactId)
    if (dataUrl === null) {
      this.db.prepare('DELETE FROM artifact_files WHERE artifact_id=? AND id=?').run(artifactId, APP_ICON)
      this.write(artifactId, ({ appIcon: _removed, ...data }) => data, false)
      return this.get(artifactId)
    }
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!match) throw new Error('An app icon must be a JPEG, PNG or WebP picture.')
    const bytes = Buffer.from(match[2]!, 'base64')
    if (bytes.length > ARTIFACT_LIMITS.file) throw new Error('That picture is larger than 2 MB.')
    this.db
      .prepare('INSERT OR REPLACE INTO artifact_files(artifact_id,id,mime,data,created_at) VALUES(?,?,?,?,?)')
      .run(artifactId, APP_ICON, match[1]!, stripJpegMetadata(bytes, match[1]!), Date.now())
    this.write(artifactId, (data) => ({ ...data, appIcon: Date.now() }), false)
    return this.get(artifactId)
  }
  /** The app icon picture as a data URL, or null while the artifact shows its emoji. */
  appIcon(artifactId: string): string | null {
    const row = this.db
      .prepare('SELECT mime,data FROM artifact_files WHERE artifact_id=? AND id=?')
      .get(artifactId, APP_ICON) as { mime: string; data: Uint8Array } | undefined
    return row ? `data:${row.mime};base64,${Buffer.from(row.data).toString('base64')}` : null
  }

  // Errors reported by any device, for Fix this

  reportError(artifactId: string, error: Omit<ArtifactError, 'at'>) {
    this.write(
      artifactId,
      (data) => ({
        ...data,
        lastError: {
          ...error,
          message: error.message.slice(0, 1000),
          steps: error.steps?.slice(-20).map((step) => step.slice(0, 200)),
          at: Date.now(),
        },
      }),
      false,
    )
  }
  clearError(artifactId: string) {
    this.write(artifactId, (data) => ({ ...data, lastError: undefined }), false)
  }

  // Runs

  saveRun(run: ArtifactRun & { undo?: PageUndo[] }) {
    const existing = this.db.prepare('SELECT data FROM artifact_runs WHERE id=?').get(run.id) as
      { data: string } | undefined
    // A call or confirmation is a moment in the run, not part of its record; the undo log stays on the host.
    const { call: _call, confirm: _confirm, ...kept } = run
    void _call
    void _confirm
    const stored = {
      ...kept,
      undo: run.undo ?? (existing ? (JSON.parse(existing.data) as { undo?: PageUndo[] }).undo : undefined),
    }
    this.db
      .prepare('INSERT OR REPLACE INTO artifact_runs(id,artifact_id,data,created_at) VALUES(?,?,?,?)')
      .run(run.id, run.artifactId, JSON.stringify(stored), run.startedAt)
    this.db
      .prepare(
        'DELETE FROM artifact_runs WHERE artifact_id=? AND id NOT IN (SELECT id FROM artifact_runs WHERE artifact_id=? ORDER BY created_at DESC LIMIT 50)',
      )
      .run(run.artifactId, run.artifactId)
    const { undo: _undo, ...visible } = run
    void _undo
    this.changed(run.artifactId, visible)
  }
  runs(artifactId: string): ArtifactRun[] {
    this.row(artifactId)
    return (
      this.db
        .prepare('SELECT data FROM artifact_runs WHERE artifact_id=? ORDER BY created_at DESC LIMIT 50')
        .all(artifactId) as {
        data: string
      }[]
    ).map((row) => {
      const { undo: _undo, ...run } = JSON.parse(row.data) as ArtifactRun & { undo?: PageUndo[] }
      void _undo
      return run
    })
  }
  run(id: string): ArtifactRun & { undo?: PageUndo[] } {
    const row = this.db.prepare('SELECT data FROM artifact_runs WHERE id=?').get(id) as { data: string } | undefined
    if (!row) throw new Error('Run not found.')
    return JSON.parse(row.data)
  }
  /** Puts back every record a run changed, newest change first, as one step. */
  undoRun(id: string): ArtifactRun {
    const run = this.run(id)
    if (run.status === 'undone') return run
    if (run.status === 'running') throw new Error('Stop the run before undoing it.')
    this.db.exec('SAVEPOINT undo_run')
    try {
      for (const change of [...(run.undo ?? [])].reverse()) {
        if (change.before) this.putRecord(run.artifactId, change.before)
        else
          this.db
            .prepare('DELETE FROM artifact_records WHERE artifact_id=? AND collection=? AND id=?')
            .run(run.artifactId, change.collection, change.id)
      }
      this.db.exec('RELEASE undo_run')
    } catch (error) {
      this.db.exec('ROLLBACK TO undo_run; RELEASE undo_run')
      throw error
    }
    const next = { ...run, status: 'undone' as const }
    this.saveRun(next)
    return next
  }

  // Share links

  /** A share link; `editor` names the one person it lets edit the artifact's text. */
  share(artifactId: string, canAdd: boolean, editor?: string): ArtifactShare {
    this.row(artifactId)
    const token = randomBytes(18).toString('base64url')
    const now = Date.now()
    const share: ArtifactShare = {
      token,
      artifactId,
      canAdd,
      ...(editor ? { editor } : {}),
      createdAt: now,
      expiresAt: now + 30 * 86_400_000,
    }
    this.db
      .prepare('INSERT INTO artifact_shares(token,artifact_id,data,created_at,expires_at) VALUES(?,?,?,?,?)')
      .run(token, artifactId, JSON.stringify({ canAdd, ...(editor ? { editor } : {}) }), now, share.expiresAt)
    return share
  }
  shares(artifactId: string): ArtifactShare[] {
    return (
      this.db
        .prepare(
          'SELECT token,artifact_id,data,created_at,expires_at FROM artifact_shares WHERE artifact_id=? AND expires_at>? ORDER BY created_at DESC',
        )
        .all(artifactId, Date.now()) as {
        token: string
        artifact_id: string
        data: string
        created_at: number
        expires_at: number
      }[]
    ).map((row) => ({
      token: row.token,
      artifactId: row.artifact_id,
      ...shareData(row.data),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    }))
  }
  renewShare(token: string): ArtifactShare {
    this.db.prepare('UPDATE artifact_shares SET expires_at=? WHERE token=?').run(Date.now() + 30 * 86_400_000, token)
    return this.resolveShare(token)
  }
  revokeShare(token: string) {
    this.db.prepare('DELETE FROM artifact_shares WHERE token=?').run(token)
  }
  /** A live share link, or an error a viewer can read. */
  resolveShare(token: string): ArtifactShare {
    const row = this.db
      .prepare('SELECT token,artifact_id,data,created_at,expires_at FROM artifact_shares WHERE token=?')
      .get(token) as
      { token: string; artifact_id: string; data: string; created_at: number; expires_at: number } | undefined
    if (!row || row.expires_at <= Date.now()) throw new Error('This share link expired or was revoked.')
    return {
      token: row.token,
      artifactId: row.artifact_id,
      ...shareData(row.data),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    }
  }

  markPublished(artifactId: string, published: NonNullable<ArtifactInfo['published']>) {
    this.write(artifactId, (data) => ({ ...data, published }), false)
  }
  markGrewInto(artifactId: string, grewInto: NonNullable<ArtifactInfo['grewInto']>) {
    this.write(artifactId, (data) => ({ ...data, grewInto }), false)
  }
}

/** One record change a run made: the record before it (none when the run added it). */
export interface PageUndo {
  collection: string
  id: string
  before: ArtifactRecord | null
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += char
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.slice(0, ARTIFACT_LIMITS.records + 1)
}

/** Drops JPEG APP1 (EXIF, which carries location) segments; other formats are stored as given. */
export function stripJpegMetadata(bytes: Buffer, mime: string): Buffer {
  if (mime !== 'image/jpeg' || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes
  const parts: Buffer[] = [bytes.subarray(0, 2)]
  let offset = 2
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]!
    if (marker === 0xda) break
    const length = bytes.readUInt16BE(offset + 2)
    if (marker !== 0xe1) parts.push(bytes.subarray(offset, offset + 2 + length))
    offset += 2 + length
  }
  parts.push(bytes.subarray(offset))
  return Buffer.concat(parts)
}
