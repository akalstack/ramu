import { useState } from 'react'
import { useSay } from '../i18n'
import { Button } from './ui'

/**
 * The first rows of a long list the phone already holds, and Show more under them, as the desktop's settings lists do.
 * `resetKey` (a search or filter) goes back to the first rows when it changes.
 */
export function usePaged<T>(items: readonly T[], size = 50, resetKey = '') {
  const say = useSay()
  const [page, setPage] = useState({ key: resetKey, count: size })
  const count = page.key === resetKey ? page.count : size
  return {
    shown: items.slice(0, count),
    more:
      items.length > count ? (
        <Button
          kind="ghost"
          title={say('Show {0} more', { 0: Math.min(size, items.length - count) })}
          onPress={() => setPage({ key: resetKey, count: count + size })}
        />
      ) : null,
  }
}
