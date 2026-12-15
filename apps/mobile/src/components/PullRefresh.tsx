import { useEffect, useState } from 'react'
import { RefreshControl, type RefreshControlProps } from 'react-native'
import { useTheme } from '../theme'

/** A slow host's read can take minutes; the spinner leaves after this and the read finishes behind the page. */
const PULL_SPIN_MS = 10_000

/** The platform's pull-to-refresh, in the theme's colour, that never stays spinning on a read that has not answered. */
export function PullRefresh({ refreshing, ...props }: RefreshControlProps) {
  const { c } = useTheme()
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    if (!refreshing) return setExpired(false)
    const timer = setTimeout(() => setExpired(true), PULL_SPIN_MS)
    return () => clearTimeout(timer)
  }, [refreshing])
  // Android's scroll view wraps itself in this element, so every prop it is given is passed on.
  return <RefreshControl tintColor={c.text2} colors={[c.text2]} {...props} refreshing={refreshing && !expired} />
}
