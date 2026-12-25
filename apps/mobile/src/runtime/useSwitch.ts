import { useEffect, useRef, useState } from 'react'

/** How long a switch waits for its setting to be read again after the host took it, before it shows what was read. */
const READ_AGAIN_MS = 5000

/**
 * A switch that shows where it was put while its change is on its way. `change` may answer with a promise: the switch
 * goes back when that rejects or resolves with `false`, and otherwise stays until `value` follows.
 */
export function useSwitch(value: boolean, change: (value: boolean) => unknown): [boolean, (value: boolean) => void] {
  const [put, setPut] = useState<{ value: boolean } | null>(null)
  if (put?.value === value) setPut(null)
  const readAgain = useRef<ReturnType<typeof setTimeout>>(undefined)
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      clearTimeout(readAgain.current)
    }
  }, [])
  const set = (next: boolean) => {
    const work = change(next)
    if (!(work instanceof Promise)) return
    const mine = { value: next }
    setPut(mine)
    const drop = () => setPut((current) => (current === mine ? null : current))
    work.then((done) => {
      if (done === false) return drop()
      if (gone.current) return
      clearTimeout(readAgain.current)
      readAgain.current = setTimeout(drop, READ_AGAIN_MS)
    }, drop)
  }
  return [put ? put.value : value, set]
}
