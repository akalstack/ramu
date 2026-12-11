import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import {
  BOUNCE_LABELS,
  INSIGHT_WINDOWS,
  checkTiming,
  insightRows,
  type DeliveryInsights,
  type InsightWindow,
} from '@ramu/shared/deliveryInsights'
import { useLoadState } from '../runtime/useLoadState'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { ListSkeleton } from './Skeleton'
import { Chip, T } from './ui'

/** Delivery insights for a project's repositories on the phone, as in the desktop's Deliver settings. */
export function DeliveryInsightsView({ hostId, projectId }: { hostId: string; projectId: string }) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [days, setDays] = useState<InsightWindow>(7)
  const [read, setRead] = useState<{ repoId: string; name: string; insights: DeliveryInsights }[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    setLoading(true)
    void (async () => {
      const repos = await runtime.current.invoke(hostId, 'repos.list', projectId)
      return Promise.all(
        repos.map(async (repo) => ({
          repoId: repo.id,
          name: repo.name,
          insights: await runtime.current.invoke(hostId, 'ship.insights', repo.id, days),
        })),
      )
    })()
      .then(
        (value) => {
          if (!current) return
          setRead(value)
          setError(null)
        },
        (reason: unknown) => current && setError(reason instanceof Error ? reason.message : String(reason)),
      )
      .finally(() => current && setLoading(false))
    return () => {
      current = false
    }
  }, [hostId, projectId, days])
  // The other window's numbers stay shown in place while these are read.
  const load = useLoadState({ hasData: !!read, loading, error: !!error })
  return (
    <View style={{ gap: space.xs }} accessibilityLabel={say('Delivery insights')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <T size={font.caption} tone="text2" style={{ flex: 1 }}>
          {say('Delivery insights')}
        </T>
        {INSIGHT_WINDOWS.map((window) => (
          <Chip
            key={window}
            small
            label={say('{0} days', { 0: window })}
            selected={days === window}
            onPress={() => setDays(window)}
          />
        ))}
      </View>
      {load.state === 'first-load' && load.skeleton ? <ListSkeleton rows={3} rowHeight={20} /> : null}
      {load.state === 'error' ? <T tone="bad">{error}</T> : null}
      {read?.map((repo) => (
        <RepoInsights key={repo.repoId} name={read.length > 1 ? repo.name : null} insights={repo.insights} />
      ))}
    </View>
  )
}

function RepoInsights({ name, insights }: { name: string | null; insights: DeliveryInsights }) {
  const say = useSay()
  const { c } = useTheme()
  const list = (title: string, empty: string, rows: { key: string; left: string; right: string; mono?: boolean }[]) => (
    <View style={{ gap: 2 }}>
      <T size={font.caption} tone="text3">
        {title}
      </T>
      {rows.length ? (
        rows.map((row) => (
          <View key={row.key} style={{ flexDirection: 'row', gap: space.s }}>
            <T size={font.caption} mono={row.mono} numberOfLines={1} style={{ flex: 1 }}>
              {row.left}
            </T>
            <T size={font.caption} tone="text2">
              {row.right}
            </T>
          </View>
        ))
      ) : (
        <T size={font.caption}>{empty}</T>
      )}
    </View>
  )
  return (
    <View style={{ gap: space.xs, backgroundColor: c.fill, borderRadius: radius.s, padding: space.s }}>
      {name ? (
        <T size={font.caption} weight="600">
          {name}
        </T>
      ) : null}
      {insightRows(insights, say).map(([label, value]) => (
        <View key={label} style={{ flexDirection: 'row', gap: space.s }}>
          <T size={font.caption} tone="text3" style={{ flex: 1 }}>
            {label}
          </T>
          <T size={font.caption}>{value}</T>
        </View>
      ))}
      {list(
        say('Why work went back'),
        say('Nothing went back.'),
        insights.bounces.map((bounce) => ({
          key: bounce.reason,
          left: say(BOUNCE_LABELS[bounce.reason]),
          right: String(bounce.count),
        })),
      )}
      {list(
        say('Slowest checks'),
        say('No checks ran.'),
        insights.slowestChecks.map((check) => ({
          key: check.command,
          left: check.command,
          right: checkTiming(check, say),
          mono: true,
        })),
      )}
      {list(
        say('Flaky tests'),
        say('No flaky tests.'),
        insights.flakyTests.map((test) => ({
          key: test.name,
          left: test.name,
          right: say(test.count === 1 ? '{0} time' : '{0} times', { 0: test.count }),
          mono: true,
        })),
      )}
    </View>
  )
}
