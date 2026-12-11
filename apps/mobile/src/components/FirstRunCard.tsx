import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import type { FirstRunView } from '@ramu/shared/firstRun'
import { ChevronRight, ListChecks } from '../icons'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { T } from './ui'

/**
 * On the thread list while the host's first run is unfinished: how many of its three steps are done, opening the steps.
 * A host from before first-run steps answers nothing, and the card stays away.
 */
export function FirstRunCard({ computerId }: { computerId: string }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  const [view, setView] = useState<FirstRunView | null>(null)
  const threads = store.chats.length
  useEffect(() => {
    let live = true
    store.invoke(computerId, 'firstRun.get').then(
      (next) => live && setView(next),
      () => live && setView(null),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the host or its thread count changes
  }, [computerId, threads])
  if (!view?.needed) return null
  const done = view.steps.filter((step) => step.state === 'done' || step.state === 'skipped').length
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('Getting started')}
      onPress={() => router.push({ pathname: '/first-run', params: { computer: computerId } })}
      style={({ pressed }) => ({
        margin: space.l,
        marginBottom: 0,
        padding: space.m,
        borderRadius: radius.m,
        backgroundColor: pressed ? c.pressed : c.fill,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
      })}
    >
      <ListChecks size={18} color={c.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <T size={font.control} weight="600">
          {say('Getting started')}
        </T>
        <T size={font.caption} tone="text2">
          {say('{0} of {1} steps done', { 0: done, 1: view.steps.length })}
        </T>
      </View>
      <ChevronRight size={16} color={c.text3} />
    </Pressable>
  )
}
