import type { AppPreferences } from '@ramu/shared/types'

/** Set once this host moved to own worktrees for new threads, so a later choice of the shared checkout stays. */
export const WORKTREE_DEFAULT_KEY = 'checkout-default:worktree'

interface AppState {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

/**
 * New threads get their own worktree by default, so parallel threads never mix uncommitted changes in one checkout.
 * Settings are saved whole, so every host that ever saved them holds the old default, `current`, as if chosen; it moves
 * to `worktree` once. A person who wants the shared checkout back sets it again and keeps it. Returns whether it moved.
 */
export function adoptWorktreeDefault(state: AppState): boolean {
  if (state.getAppState<boolean>(WORKTREE_DEFAULT_KEY, false)) return false
  const preferences = state.getAppState<Partial<AppPreferences> | null>('app-preferences', null)
  const moved = !!preferences && preferences.defaultCheckoutMode === 'current'
  if (moved) state.setAppState('app-preferences', { ...preferences, defaultCheckoutMode: 'worktree' })
  state.setAppState(WORKTREE_DEFAULT_KEY, true)
  return moved
}
