const scope = globalThis as typeof globalThis & { __ramuHotState?: Map<string, unknown> }

/**
 * Module state that survives a development hot reload. Editing a file a module imports can re-run that module while
 * parts already on screen keep the copy they started with; state made with a plain `const` would then be two states,
 * one written and the other read. In a build there are no hot reloads and this is `create()`.
 */
export function hotState<T>(name: string, create: () => T, hot = Boolean(import.meta.hot)): T {
  if (!hot) return create()
  const kept = (scope.__ramuHotState ??= new Map())
  if (!kept.has(name)) kept.set(name, create())
  return kept.get(name) as T
}
