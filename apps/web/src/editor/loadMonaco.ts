import { useEffect, useState } from 'react'
import { loadLater } from '../lib/loadLater'

type Monaco = typeof import('./monaco').monaco

let loaded: Monaco | null = null

/** The editor, which is too large to load before the app starts. */
export const loadMonaco = (): Promise<Monaco> => import('./monaco').then((module) => (loaded = module.monaco))
loadLater(loadMonaco)

/** The editor once it is loaded, at once when it already is; asked for only when `wanted`. */
export function useMonaco(wanted = true): Monaco | null {
  const [monaco, setMonaco] = useState(() => loaded)
  useEffect(() => {
    if (!wanted || monaco) return
    let left = false
    loadMonaco().then(
      (editor) => {
        if (!left) setMonaco(editor)
      },
      (error: unknown) => console.error('The editor could not load', error),
    )
    return () => {
      left = true
    }
  }, [wanted, monaco])
  return monaco
}
