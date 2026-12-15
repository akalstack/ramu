import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { ArtifactInfo, ArtifactStat } from '@ramu/shared/artifacts'
import { shortHostName } from '@ramu/shared/hostLabel'
import { font, radius, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { ago, useSay } from '../i18n'
import { T } from './ui'

const TONE: Record<NonNullable<ArtifactStat['tone']>, 'accent' | 'ok' | 'need' | 'bad'> = {
  primary: 'accent',
  success: 'ok',
  warning: 'need',
  danger: 'bad',
}

/**
 * Work's Pinned row on the phone: each pinned page of every paired host as a small card with the stat tiles it last
 * showed on any device, in the order set on the desktop. A tap opens the page.
 */
export function WorkPinned() {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const store = useStore()
  const { invoke, subscribe } = store
  const online = store.computers.filter((host) => host.status === 'online')
  const onlineKey = online.map((host) => host.id).join(',')
  const [pinned, setPinned] = useState<Record<string, ArtifactInfo[]>>({})
  const load = useCallback(
    (host: string) =>
      void invoke(host, 'artifacts.pinned').then(
        (pages) => setPinned((all) => ({ ...all, [host]: pages })),
        () => {},
      ),
    [invoke],
  )
  useEffect(() => {
    const hosts = onlineKey.split(',').filter(Boolean)
    for (const host of hosts) load(host)
    const offs = hosts.map((host) =>
      subscribe(host, (...[channel, payload]) => {
        if (
          channel === 'background:connection' ||
          (channel === 'artifacts:changed' && !(payload as { run?: unknown }).run)
        )
          load(host)
      }),
    )
    return () => offs.forEach((off) => off())
  }, [onlineKey, load, subscribe])
  const many = store.computers.length > 1
  const cards = online.flatMap((host) => (pinned[host.id] ?? []).map((page) => ({ host, page })))
  if (!cards.length) return null
  return (
    <View style={{ gap: space.s, paddingTop: space.m }} accessibilityLabel={say('Pinned')}>
      <T size={font.caption} weight="600" tone="text2" style={{ paddingHorizontal: space.l }}>
        {say('Pinned')}
      </T>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}
      >
        {cards.map(({ host, page }) => {
          const stats = page.summary?.stats ?? []
          return (
            <Pressable
              key={`${host.id}:${page.id}`}
              accessibilityRole="button"
              accessibilityLabel={say('Open {title}', { title: page.title })}
              onPress={() => {
                router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: host.id, id: page.id } })
              }}
              style={({ pressed }) => ({
                width: 176,
                minHeight: 112,
                padding: space.m,
                gap: space.s,
                borderRadius: radius.m,
                backgroundColor: pressed ? c.fill : c.raised2,
              })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <T size={font.body}>{page.icon}</T>
                <T weight="500" numberOfLines={1} style={{ flex: 1 }}>
                  {page.title}
                </T>
              </View>
              {stats.length ? (
                <View style={{ flexDirection: 'row', gap: space.m }}>
                  {stats.map((stat) => (
                    <View key={stat.label} style={{ flex: 1, minWidth: 0 }}>
                      <T
                        size={font.title}
                        weight="600"
                        tone={stat.tone ? TONE[stat.tone] : 'text'}
                        numberOfLines={1}
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {stat.value}
                      </T>
                      <T size={font.caption} tone="text2" numberOfLines={1}>
                        {stat.label}
                      </T>
                    </View>
                  ))}
                </View>
              ) : (
                <T size={font.caption} tone="text2" numberOfLines={2}>
                  {page.pendingGrants.length
                    ? say('Open it to allow what it reads.')
                    : say('Its numbers show here once it has run.')}
                </T>
              )}
              <T size={font.caption} tone="text2" numberOfLines={1} style={{ marginTop: 'auto' }}>
                {[
                  page.summary
                    ? Date.now() - page.summary.at < 60_000
                      ? say('Updated just now')
                      : say('Updated {time} ago', { time: ago(page.summary.at) })
                    : null,
                  many ? shortHostName(host.name) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </T>
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}
