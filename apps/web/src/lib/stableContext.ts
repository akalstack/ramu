import { createContext, type Context } from 'react'
import { hotState } from './hotState'

/**
 * A React context that survives a development hot reload. Editing a file a provider module imports can re-run that
 * module; a plain `createContext` then makes a second context, so components reading the new one no longer see the
 * provider already on screen and the whole window fails with "Provider missing". In a build there are no hot reloads
 * and this is `createContext`.
 */
export function stableContext<T>(name: string, initial: T, hot?: boolean): Context<T> {
  return hotState(`context:${name}`, () => Object.assign(createContext(initial), { displayName: name }), hot)
}
