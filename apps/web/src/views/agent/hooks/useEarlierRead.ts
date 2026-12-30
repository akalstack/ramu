import { useEffect, useRef } from 'react'

/** Reads turns not held yet, part by part, for as long as something is looked for in them. */
export function useEarlierRead(
  wanted: boolean,
  readEarlier: (reach: 'page' | 'wide') => Promise<void>,
  onFailed?: () => void,
) {
  const latest = useRef(onFailed)
  useEffect(() => {
    latest.current = onFailed
  })
  const still = useRef(wanted)
  useEffect(() => {
    still.current = wanted
    if (!wanted) return
    let stopped = false
    void (async () => {
      while (!stopped && still.current) {
        await readEarlier('wide')
        // What it brought is drawn before the next part is asked for.
        await new Promise((resolve) => setTimeout(resolve))
      }
    })().catch(() => {
      if (!stopped) latest.current?.()
    })
    return () => {
      stopped = true
    }
  }, [wanted, readEarlier])
}
