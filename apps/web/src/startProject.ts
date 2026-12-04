const DRAFT_KEY = 'ramu.draft.destination'

/** The destination picked for the unsent New thread draft: a project, No project or Auto. Kept per host with the draft. */
export function draftDestination(storage: Pick<Storage, 'getItem'> = localStorage): string | null {
  try {
    return storage.getItem(DRAFT_KEY)
  } catch {
    return null
  }
}

export function rememberDraftDestination(choice: string, storage: Pick<Storage, 'setItem'> = localStorage) {
  try {
    storage.setItem(DRAFT_KEY, choice)
  } catch {
    // The choice only fails to survive a restart.
  }
}

/** Once the draft is sent, New thread goes back to its default destination. */
export function clearDraftDestination(storage: Pick<Storage, 'removeItem'> = localStorage) {
  try {
    storage.removeItem(DRAFT_KEY)
  } catch {
    // Nothing to clear when the store is blocked.
  }
}
