import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { sameValue, setSettingValue, settingValue } from '@ramu/shared/settingsCompatibility'
import type { AppPreferences, ModelPreferences } from '@ramu/shared/types'
import type { StagedChange } from './stagedChanges'

// Settings on the desktop apply each change at once with Undo, as the phone does. These are the parts of that the
// panel decides without the screen: what a save replaced, how Undo puts it back, and when the next save may run.

/** What a save replaced: each preference path's old value, the old model sets, and each staged setting. */
export interface SavedBefore {
  paths: [path: string, value: unknown][]
  models: ModelPreferences | null
  staged: StagedChange[]
}

/** A provider's program path is required wherever the provider has an entry; blank finds the program as if unset. */
const PROGRAM_PATH = /^providerBinaries\.[^.]+\.binary$/

/** What saving `paths` (and the model sets, when `models` is given) replaces in `saved`, for its Undo. */
export function savedBefore(
  saved: AppPreferences,
  paths: Iterable<string>,
  models: ModelPreferences | null,
  staged: Iterable<StagedChange>,
): SavedBefore {
  return {
    paths: [...new Set(paths)]
      .filter((path) => path !== '$models')
      .map((path): [string, unknown] => [
        path,
        structuredClone(settingValue(saved, path) ?? (PROGRAM_PATH.test(path) ? '' : undefined)),
      ]),
    models: models ? structuredClone(models) : null,
    staged: [...staged],
  }
}

/** `draft` with every path a save changed put back as it was before it. */
export function restoreBefore(draft: AppPreferences, before: SavedBefore): AppPreferences {
  const next = structuredClone(draft) as unknown as Record<string, unknown>
  for (const [path, value] of before.paths) setSettingValue(next, path, structuredClone(value))
  return next as unknown as AppPreferences
}

/**
 * What the Undo toast says: the one setting changed, by its Settings title, else that settings changed; null when the
 * save changed nothing Undo can put back (the environment alone, whose fields keep their own text).
 */
export function undoTitle(before: SavedBefore): { title: string } | { many: true } | null {
  const changed = [...before.paths.map(([path]) => path), ...(before.models ? ['$models'] : [])]
  if (!changed.length && !before.staged.length) return null
  const entry = changed.length === 1 && !before.staged.length ? catalogEntryFor(changed[0]!) : undefined
  return entry ? { title: entry.title } : { many: true }
}

/**
 * The unsaved changes by their content, so a refused write is recognised again. A save replaces the objects holding
 * them (the marked paths, what is still staged) even when nothing in them changed.
 */
export function draftKey(
  preferences: AppPreferences,
  models: ModelPreferences,
  paths: Iterable<string>,
  staged: Iterable<[string, StagedChange]>,
): string {
  return JSON.stringify([
    preferences,
    models,
    [...new Set(paths)].sort(),
    [...staged].map(([key, change]) => [key, change.value]),
  ])
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * `draft` moved onto what is saved now: a value the person had not changed since `before` takes the value in `after`,
 * so a change made elsewhere is never read as theirs, shown as unsaved or written back over. Their own changes stay.
 */
export function rebaseDraft<T>(draft: T, before: T, after: T): T {
  if (sameValue(draft, before)) return structuredClone(after)
  if (sameValue(before, after) || !isRecord(draft) || !isRecord(before) || !isRecord(after)) return draft
  const next: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(draft), ...Object.keys(after)])) {
    const value = rebaseDraft(draft[key], before[key], after[key])
    if (value !== undefined) next[key] = value
  }
  return next as T
}

/**
 * Whether a new "Delete archived threads after" window deletes threads sooner than the saved one, which Settings
 * confirms once before saving. 0 keeps archived threads forever, so any number of days is sooner than it.
 */
export function shortensDeleteWindow(saved: number, next: number): boolean {
  if (next === 0) return false
  return saved === 0 || next < saved
}

/**
 * What the panel does with changes not saved yet. `typing`: a text field on the page has focus, which waits for it to
 * lose focus or for Enter (`committing`). `failed`: these drafts were refused already, so they wait for the next change
 * rather than repeating the refusal. A shorter delete window asks first unless `allowedDays` is the one confirmed.
 */
export function autoSaveStep(input: {
  typing: boolean
  committing: boolean
  failed: boolean
  savedDays: number
  days: number
  allowedDays: number | null
}): 'wait' | 'confirm-shorter' | 'save' {
  if (input.typing && !input.committing) return 'wait'
  if (input.failed && !input.committing) return 'wait'
  if (shortensDeleteWindow(input.savedDays, input.days) && input.allowedDays !== input.days) return 'confirm-shorter'
  return 'save'
}
