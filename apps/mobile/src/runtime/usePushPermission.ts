import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

type PushPermission = { granted: boolean; canAskAgain: boolean }

/** Loaded when it is needed, as the store does: the module is not there in every build. */
const readPermission = () => import('./push').then((push) => push.readPushPermission())

/**
 * Whether the phone lets Ramu notify: read, never asked for, as the screen opens and on the way back from the phone's
 * settings. `read` reads it again and answers null where there is none to read.
 */
export function usePushPermission() {
  const [permission, setPermission] = useState<PushPermission | null>(null)
  const read = useCallback(async () => {
    const next = await readPermission().catch(() => null)
    setPermission(next)
    return next
  }, [])
  useEffect(() => {
    void read()
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read()
    })
    return () => app.remove()
  }, [read])
  return { permission, read }
}
