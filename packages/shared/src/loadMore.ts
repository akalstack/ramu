// Load more for a list whose first page comes from its own read: the pages after it are kept here, per list, and a new
// first page reads the same number of pages again from it, so a refresh shows what changed in them too. What was shown
// stays until the pages read again replace it, so a refresh never shortens the list.

export interface LoadMoreState<Extra> {
  /** What Load more added to the first page; null before it was pressed. */
  readonly extra: Extra | null
  /** Pages added, which a new first page reads again. */
  readonly pages: number
  /** Load more is reading. */
  readonly loading: boolean
  /** Why the last Load more failed; the button tries again. */
  readonly error: string | null
}

export interface LoadMore<Base, Extra> {
  getState(): LoadMoreState<Extra>
  subscribe(listener: () => void): () => void
  /** Reads the page after `base` and what was added to it. */
  more(base: Base): Promise<void>
  /** A new first page: reads the pages added before again after it. Calling it with the same `base` does nothing. */
  rebase(base: Base): Promise<void>
  /** Forgets every added page, such as when the list's filter changes what its first page is. */
  reset(): void
}

/**
 * `step` reads the page after `base` and `extra` (null for the first added page) and returns them all, or throws. Reads
 * the list asked for before a newer one are dropped, so a slow page cannot land on a newer first page.
 */
export function createLoadMore<Base, Extra>(
  step: (base: Base, extra: Extra | null) => Promise<Extra>,
): LoadMore<Base, Extra> {
  let state: LoadMoreState<Extra> = { extra: null, pages: 0, loading: false, error: null }
  let generation = 0
  let lastBase: Base | undefined
  const listeners = new Set<() => void>()
  const set = (patch: Partial<LoadMoreState<Extra>>) => {
    state = { ...state, ...patch }
    for (const listener of listeners) listener()
  }
  const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async more(base) {
      if (state.loading) return
      lastBase = base
      const current = generation
      set({ loading: true, error: null })
      try {
        const extra = await step(base, state.extra)
        if (current === generation) set({ extra, pages: state.pages + 1, loading: false })
      } catch (error) {
        if (current === generation) set({ loading: false, error: message(error) })
      }
    },
    async rebase(base) {
      if (base === lastBase) return
      lastBase = base
      const pages = state.pages
      if (!pages) return
      const current = ++generation
      let extra: Extra | null = null
      let read = 0
      try {
        for (; read < pages; read++) extra = await step(base, extra)
      } catch {
        // The pages read again before the failure stand; Load more continues from them.
      }
      if (current !== generation) return
      // Nothing read again keeps what was shown; it is read again on the next refresh.
      if (read) set({ extra, pages: read, loading: false, error: null })
      else set({ loading: false })
    },
    reset() {
      generation++
      lastBase = undefined
      set({ extra: null, pages: 0, loading: false, error: null })
    },
  }
}
