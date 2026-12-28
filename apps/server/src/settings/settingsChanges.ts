import { randomUUID } from 'node:crypto'
import {
  PERSON_ONLY,
  sameValue,
  type AgentSettingMark,
  type SettingEdit,
  type SettingSchema,
  type SettingsSnapshot,
  type SharedSetting,
} from '@ramu/shared/settingsCompatibility'
import { catalogEntryFor, findSettingsEntries, retiredSetting } from '@ramu/shared/settingsCatalog'
import { SETTINGS_MENU, type SettingsMenuId } from '@ramu/shared/settingsMenu'
import type { SettingsChangeCard, SettingsChangeRow } from '@ramu/shared/settingsChanges'
import type { AgentSessionInfo, ProviderCatalog } from '@ramu/shared/types'
import { applySettingEdits, validateSettingModels } from '../sharedSettings'
import { appPreferences, appPreferencesSchema } from '../ipc/preferences'
import { RepositorySettings } from './repositorySettings'

const CARDS = 'settings-change-cards'
const MARKS = 'settings-agent-marks'
/** Cards kept per host; the oldest go first. */
const MAX_CARDS = 200

/** Settings Ramu stores on the host, read and saved the way Settings itself saves them. */
export interface SettingsAccess {
  snapshot(): Promise<SettingsSnapshot>
  /** Saves through the same checks as Settings; refuses an edit whose `before` is no longer the saved value. */
  patch(edits: SettingEdit[]): Promise<SettingsSnapshot>
}

interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

interface Sessions {
  get(sessionId: string): Pick<AgentSessionInfo, 'taskId' | 'settings'>
  settingsChangeShown(sessionId: string, cardId: string): void
}

const pageLabel = (section: SettingsMenuId) => SETTINGS_MENU.find((entry) => entry.id === section)?.label ?? section

/**
 * Settings that decide how long agents run on their own, which browser and sign-ins they use, or which tools they can
 * call, and what threads of a repository push by themselves. An agent may ask, but the person presses Apply in every access mode, Full access included.
 */
const ALWAYS_ASKS = /^(?:goals|agentBrowser)\.|^repository\..+\.finishedWork$/

/** A setting's constraints for an agent: the values it may ask for, without Settings' own annotations. */
function allowedValues(schema: SettingSchema): SettingSchema {
  return Object.fromEntries(
    Object.entries(schema).filter(([key]) => !['description', 'title', '$schema', PERSON_ONLY].includes(key)),
  )
}

/** Refuses a model this host does not list, so a typo never empties or fills a list; ones already there may stay. */
function checkListedModels(path: string, before: unknown, value: unknown, catalogs: ProviderCatalog[]): void {
  const keys = (entry: unknown): unknown[] =>
    (path === 'favoriteModels' || path === 'startedThreads.excludedModels') && Array.isArray(entry)
      ? entry
      : path === 'visibleModels' && entry && typeof entry === 'object'
        ? Object.entries(entry).flatMap(([provider, ids]) =>
            Array.isArray(ids) ? (ids.length ? ids.map((id) => `${provider}:${String(id)}`) : [`${provider}:`]) : [],
          )
        : []
  const known = new Set([
    ...keys(before),
    ...catalogs.flatMap((catalog) => catalog.models.map((model) => `${model.provider}:${model.id}`)),
  ])
  const unknown = keys(value).find((key) => !known.has(key))
  if (unknown !== undefined) throw new Error(`This host does not list the model “${String(unknown)}”.`)
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * What agents ask to change in Ramu's settings. Each request lands in a card in the thread and, as the autonomy policy's
 * Undo tier, applies at once with Undo in every access mode, unless a row always asks (`ALWAYS_ASKS`). A setting
 * marked `PERSON_ONLY` (access, security, accounts) is never changed here.
 * Rows an agent changed keep a mark naming the thread until the person changes them again.
 */
export class SettingsChanges {
  constructor(
    private readonly store: Store,
    private readonly sessions: Sessions,
    private readonly settings: SettingsAccess,
    private readonly threadName: (taskId: string) => string,
    private readonly changed: () => void,
    private readonly repositories?: RepositorySettings,
  ) {}

  /** The host's settings with those of its repositories. */
  private async snapshot(): Promise<SettingsSnapshot> {
    const snapshot = await this.settings.snapshot()
    return this.repositories
      ? { ...snapshot, settings: [...snapshot.settings, ...this.repositories.settings()] }
      : snapshot
  }

  private async patch(edits: SettingEdit[]): Promise<void> {
    const own = edits.filter((edit) => !RepositorySettings.owner(edit.path))
    const ofRepositories = edits.filter((edit) => RepositorySettings.owner(edit.path))
    this.repositories?.check(ofRepositories)
    if (own.length) await this.settings.patch(own)
    this.repositories?.save(ofRepositories)
  }

  /** A row's title and page: Settings' own, or a repository's on Settings → Repositories. */
  private entry(path: string): Pick<SettingsChangeRow, 'title' | 'section' | 'repository'> | null {
    const own = catalogEntryFor(path)
    if (own) return { title: own.title, section: own.section }
    const found = this.repositories?.entry(path)
    return found ? { title: found.row.title, section: 'projects', repository: found.repository } : null
  }

  /** The settings of these repositories that match `query`, as `find` gives the host's. */
  findIn(ids: readonly string[], query: string) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return (this.repositories?.settings([...ids]) ?? []).flatMap((field) => {
      const { row, repository } = this.repositories!.entry(field.path)!
      const text = `${row.title} ${row.help} ${repository} repository`.toLowerCase()
      if (!words.every((word) => text.includes(word))) return []
      return {
        title: row.title,
        repository,
        page: pageLabel('projects'),
        help: row.help,
        path: field.path,
        current: field.value ?? null,
        allowed: allowedValues(field.schema),
        change: 'agent' as const,
        ...(ALWAYS_ASKS.test(field.path) ? { alwaysAsks: true as const } : {}),
        where: `Settings → ${pageLabel('projects')} → ${repository} → ${row.title}`,
      }
    })
  }

  list(): SettingsChangeCard[] {
    return this.store.getAppState<SettingsChangeCard[]>(CARDS, [])
  }

  get(cardId: string): SettingsChangeCard | null {
    return this.list().find((card) => card.id === cardId) ?? null
  }

  private save(card: SettingsChangeCard): SettingsChangeCard {
    const others = this.list().filter((entry) => entry.id !== card.id)
    this.store.setAppState(CARDS, [...others, card].slice(-MAX_CARDS))
    this.changed()
    return card
  }

  /** Rows an agent changed that the person has not changed since. */
  marks(): AgentSettingMark[] {
    return this.store.getAppState<AgentSettingMark[]>(MARKS, [])
  }

  /** The person saved these rows themselves, so they no longer show an agent's change. */
  personChanged(paths: string[]): void {
    const marks = this.marks()
    const kept = marks.filter((mark) => !paths.includes(mark.path))
    if (kept.length !== marks.length) this.store.setAppState(MARKS, kept)
  }

  private mark(card: SettingsChangeCard): void {
    const thread = this.threadName(card.taskId)
    const paths = card.rows.map((row) => row.path)
    this.store.setAppState(MARKS, [
      ...this.marks().filter((mark) => !paths.includes(mark.path)),
      ...paths.map((path) => ({ path, taskId: card.taskId, thread, at: Date.now() })),
    ])
  }

  /** Settings rows matching `query`, with what an agent may do with each. */
  async find(query: string) {
    const snapshot = await this.settings.snapshot()
    return findSettingsEntries(query, pageLabel).map((entry) => {
      const field = entry.path ? snapshot.settings.find((setting) => setting.path === entry.path) : undefined
      const where = `Settings → ${pageLabel(entry.section)} → ${entry.title}`
      return {
        title: entry.title,
        page: pageLabel(entry.section),
        ...(entry.help ? { help: entry.help } : {}),
        ...(!field
          ? { change: 'yourself' as const }
          : {
              path: field.path,
              current: field.value ?? null,
              allowed: allowedValues(field.schema),
              change: field.agentMayChange ? ('agent' as const) : ('yourself' as const),
              ...(field.agentMayChange && ALWAYS_ASKS.test(field.path) ? { alwaysAsks: true as const } : {}),
            }),
        where,
      }
    })
  }

  /** Validates edits as a save would, without saving: the schema, the whole batch, and any model they name. */
  private check(snapshot: SettingsSnapshot, all: SettingEdit[]): void {
    this.repositories?.check(all.filter((edit) => RepositorySettings.owner(edit.path)))
    const edits = all.filter((edit) => !RepositorySettings.owner(edit.path))
    const preferences = (snapshot.preferences ?? {}) as Record<string, unknown>
    applySettingEdits(
      appPreferencesSchema,
      appPreferences,
      preferences as Parameters<typeof applySettingEdits>[2],
      edits.filter((edit) => !edit.path.startsWith('$')),
    )
    validateSettingModels(edits, snapshot.catalogs ?? [])
    for (const edit of edits) checkListedModels(edit.path, edit.before, edit.value, snapshot.catalogs ?? [])
  }

  /**
   * An agent's request: refused for a setting Settings does not show, one only the person may change, or a value the
   * setting does not allow. Otherwise a card shows it, applied at once in Full access
   * unless a row in it always asks.
   */
  async request(sessionId: string, requested: { path: string; value: unknown }[], reason: string) {
    const session = this.sessions.get(sessionId)
    const snapshot = await this.snapshot()
    if (new Set(requested.map((change) => change.path)).size !== requested.length)
      throw new Error('Each setting can appear once in a change.')
    // A retired setting changes nothing; the agent is told what decides it now, beside whatever else it asked.
    const retired = requested.flatMap((change) => {
      const gone = retiredSetting(change.path)
      return gone ? [{ path: change.path, note: gone.note }] : []
    })
    const notes = retired.length ? { retired } : {}
    const changes = requested.filter((change) => !retiredSetting(change.path))
    const rows: SettingsChangeRow[] = []
    const fields: SharedSetting[] = []
    for (const change of changes) {
      const entry = this.entry(change.path)
      const field = snapshot.settings.find((setting) => setting.path === change.path)
      if (!entry || !field)
        throw new Error(`There is no setting “${change.path}” you can change. Find the row with settings_find.`)
      if (!field.agentMayChange)
        throw new Error(
          `Only the person can change “${entry.title}”. Ask them to open Settings → ${pageLabel(entry.section)} → ${entry.title}. Nothing was changed.`,
        )
      const value = this.repositories?.kept(change.path, change.value) ?? change.value
      if (sameValue(field.value, value)) continue
      rows.push({
        path: change.path,
        ...entry,
        before: field.value,
        value,
      })
      fields.push(field)
    }
    if (!rows.length) return { state: 'unchanged' as const, ...notes }
    try {
      this.check(
        snapshot,
        rows.map((row, index) => ({
          path: row.path,
          schema: fields[index]!.schema,
          before: row.before,
          value: row.value,
        })),
      )
    } catch (error) {
      throw new Error(`${errorText(error)} Nothing was changed.`, { cause: error })
    }
    const asked: SettingsChangeCard = {
      id: randomUUID(),
      sessionId,
      taskId: session.taskId,
      reason,
      rows,
      state: 'waiting',
      createdAt: Date.now(),
    }
    // Applied before its card exists, so the card never asks the person for something already decided.
    const atOnce = !rows.some((row) => ALWAYS_ASKS.test(row.path))
    const settled = this.save(atOnce ? await this.applied(asked) : asked)
    this.sessions.settingsChangeShown(sessionId, settled.id)
    return {
      state: settled.state,
      cardId: settled.id,
      rows: rows.map(({ path, title, before, value }) => ({ path, title, before, value })),
      ...(settled.error ? { error: settled.error } : {}),
      ...notes,
    }
  }

  private require(cardId: string): SettingsChangeCard {
    const card = this.get(cardId)
    if (!card) throw new Error('This card is gone. Ask the agent again.')
    return card
  }

  /** Saves a waiting card. A row changed since the agent asked is refused, and the card keeps why. */
  async apply(cardId: string): Promise<SettingsChangeCard> {
    const card = this.require(cardId)
    if (card.state !== 'waiting') return card
    return this.save(await this.applied(card))
  }

  /** The card as it stands once its rows are saved, or with why they were not. */
  private async applied(card: SettingsChangeCard): Promise<SettingsChangeCard> {
    const snapshot = await this.snapshot()
    const moved = card.rows.find(
      (row) => !sameValue(snapshot.settings.find((setting) => setting.path === row.path)?.value, row.before),
    )
    if (moved)
      return {
        ...card,
        error: `“${moved.title}” changed after the agent asked. Open it in Settings to choose.`,
      }
    try {
      await this.patch(this.edits(snapshot, card.rows, 'forward'))
    } catch (error) {
      return { ...card, error: errorText(error) }
    }
    this.mark(card)
    return { ...card, state: 'applied', error: undefined }
  }

  /** Puts back the values from before an applied card; refused for a row the person changed since. */
  async undo(cardId: string): Promise<SettingsChangeCard> {
    const card = this.require(cardId)
    if (card.state !== 'applied') return card
    const snapshot = await this.snapshot()
    const moved = card.rows.find(
      (row) => !sameValue(snapshot.settings.find((setting) => setting.path === row.path)?.value, row.value),
    )
    if (moved)
      return this.save({
        ...card,
        error: `“${moved.title}” was changed after the agent changed it, so Undo would overwrite that. Open it in Settings to choose.`,
      })
    try {
      await this.patch(this.edits(snapshot, card.rows, 'back'))
    } catch (error) {
      return this.save({ ...card, error: errorText(error) })
    }
    this.personChanged(card.rows.map((row) => row.path))
    return this.save({ ...card, state: 'undone', error: undefined })
  }

  dismiss(cardId: string): SettingsChangeCard {
    const card = this.require(cardId)
    return card.state === 'waiting' ? this.save({ ...card, state: 'dismissed', error: undefined }) : card
  }

  private edits(snapshot: SettingsSnapshot, rows: SettingsChangeRow[], direction: 'forward' | 'back'): SettingEdit[] {
    return rows.map((row) => {
      const field = snapshot.settings.find((setting) => setting.path === row.path)
      if (!field) throw new Error(`This host no longer has “${row.title}”.`)
      return direction === 'forward'
        ? { path: row.path, schema: field.schema, before: row.before, value: row.value }
        : { path: row.path, schema: field.schema, before: row.value, value: row.before }
    })
  }
}
