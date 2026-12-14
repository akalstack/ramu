import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { presentSurface, type Surface, type SurfaceKind } from './presentation'

// iOS reports a dismissal itself; elsewhere the closing animation's length is all there is to go by.
const BACKUP_MS = Platform.OS === 'ios' ? 1500 : 400

/**
 * Records something presented over the app for as long as `up`. Returns what to call when the system says it has left.
 */
export function usePresentation(kind: SurfaceKind, up: boolean, close?: () => void): () => void {
  const surface = useRef<Surface | null>(null)
  const latestClose = useRef(close)
  latestClose.current = close
  useEffect(() => {
    if (!up) return
    // Reopened while still leaving: it is this one again, not something to wait for.
    surface.current?.dismissed()
    const mine = presentSurface(kind, () => latestClose.current?.())
    surface.current = mine
    return () => mine.closing(BACKUP_MS)
  }, [kind, up])
  return () => surface.current?.dismissed()
}
