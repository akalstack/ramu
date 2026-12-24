import { useEffect, useState } from 'react'
import { LoadingDots } from '@/components/loading-dots'
import { t, useLanguage } from '../i18n'

/** A read this quick is not worth naming what it waits for. */
const NAMED_AFTER_MS = 1_500
const NAMED = 3

/**
 * Under a list whose other parts are here: which repositories or trackers are still being read, once that has taken a
 * moment. It sits after the rows, so it moves none of them.
 */
export function StillReading({ names }: { names: readonly string[] }) {
  useLanguage()
  const waiting = names.length > 0
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!waiting) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), NAMED_AFTER_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  if (!waiting || !slow) return null
  const more = names.length - NAMED
  const listed = names.slice(0, NAMED).join(', ')
  return (
    <p role="status" className="m-0 flex items-center gap-2 px-2 pt-2 text-caption text-(--text-3)">
      <LoadingDots />
      <span className="min-w-0 truncate" title={names.join(', ')}>
        {more > 0
          ? t('Still reading {0} and {1} more', { '0': listed, '1': more })
          : t('Still reading {0}', { '0': listed })}
      </span>
    </p>
  )
}
