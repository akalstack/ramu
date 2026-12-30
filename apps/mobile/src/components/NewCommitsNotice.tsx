import { View } from 'react-native'
import { newCommitsText } from '@ramu/shared/pullRequests'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { Button, Card, RowAction, T } from './ui'

/** Newer commits than the diff shows, and how loading them stands. */
export interface NewCommits {
  /** How many, or null where the service cannot say. */
  count: number | null
  loading: boolean
  /** Why the last load failed; the diff read before stays. */
  error: string | null
  /** The host's name while it cannot be reached, so nothing can be loaded. */
  offline: string | null
  /** That host is being connected to, so it is not called offline yet. */
  connecting: boolean
  onLoad: () => void
}

/**
 * Offers the commits pushed since the diff was read, which never changes by itself. `hint` says what waits for them;
 * a host that is away or a load that failed is said in its place.
 */
export function NewCommitsNotice({ commits, hint }: { commits: NewCommits; hint?: string }) {
  const say = useSay()
  const { count, loading, error, offline, connecting, onLoad } = commits
  const failed = !loading && !offline && !!error
  const detail = offline
    ? connecting
      ? say('Connecting…')
      : say('Offline · you can load them once {0} is back', { 0: offline })
    : failed
      ? say('Could not load them: {0}', { 0: error })
      : hint
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m }}>
      <View style={{ flex: 1, gap: 2 }} accessibilityLiveRegion="polite">
        <T size={font.control} weight="500">
          {say(...newCommitsText(count))}
        </T>
        {detail ? (
          <T size={font.caption} tone={failed ? 'bad' : 'text2'}>
            {detail}
          </T>
        ) : null}
      </View>
      {loading || offline ? (
        <Button title={loading ? say('Loading…') : say('Load')} kind="secondary" size="sm" disabled />
      ) : (
        <RowAction label={failed ? say('Try again') : say('Load')} onPress={onLoad} />
      )}
    </Card>
  )
}
