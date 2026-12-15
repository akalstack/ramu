/**
 * What the phone's rename forms decide, kept apart from the screens: what a Save would store, and where a suggested
 * name comes from. A suggestion only ever fills the field; the name is stored by Save and nothing else.
 */

/**
 * The name Save would store, or null while there is nothing to save: empty (unless an empty name is allowed, as when it
 * restores a default), unchanged or too long.
 */
export function nameToSave(draft: string, current: string, maxLength = 200, allowEmpty = false): string | null {
  const next = draft.trim()
  if ((!next && !allowEmpty) || next === current.trim() || next.length > maxLength) return null
  return next
}

export interface NameSuggestion {
  title: string
  /**
   * Set when an older host stored the suggestion as it made it. Cancel calls it to put the earlier title back, so a name
   * the person never saved does not stay.
   */
  undo?: () => Promise<unknown>
}

/** A host that predates `tasks.suggestTitle` says so by name; any other failure is the suggestion failing. */
export const lacksMethod = (error: unknown): boolean => /unknown method|update this host/i.test(String(error))

/** The host calls a suggestion needs; the second and third are only for a host without `suggest`. */
export interface SuggestCalls {
  suggest(): Promise<{ title: string }>
  generate(): Promise<{ title: string }>
  rename(title: string): Promise<unknown>
}

/**
 * Asks the host for a title to offer. A current host drafts one and stores nothing. An older host has only
 * `tasks.generateTitle`, which stores what it makes, so the earlier title is kept to put back on Cancel.
 */
export async function suggestName(calls: SuggestCalls, current: string): Promise<NameSuggestion> {
  try {
    return { title: (await calls.suggest()).title }
  } catch (error) {
    if (!lacksMethod(error)) throw error
  }
  const { title } = await calls.generate()
  return { title, undo: () => calls.rename(current) }
}
