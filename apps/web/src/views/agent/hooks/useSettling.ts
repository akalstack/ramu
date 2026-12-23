import { useEffect, useState } from 'react'

/**
 * Whether the transcript is still being put in place: from the first render, or from the moment it fell `behind` (hidden,
 * loading, catching up), until the frames that draw what it holds have passed. Nothing drawn then makes an entrance.
 */
export function useSettling(behind: boolean): boolean {
  const [settling, setSettling] = useState(true)
  if (behind && !settling) setSettling(true)
  useEffect(() => {
    if (behind) return
    // Two frames: the list draws the rows it has not measured yet in the one after they were added.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setSettling(false))
    })
    return () => cancelAnimationFrame(frame)
  }, [behind])
  return behind || settling
}
