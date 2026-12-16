import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useLatestStore, useStore } from '../runtime/store'
import { useThreadChanges } from '../runtime/threadChanges'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { tap, T } from './ui'

/**
 * Review changes for a thread a card names, with its line counts: opens its changes straight away, and Back returns
 * here. Absent while there is nothing to review.
 */
export function ReviewChanges({ thread, filled = false }: { thread: Chat; filled?: boolean }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const latestStore = useLatestStore()
  const router = useRouter()
  const changes = useThreadChanges(store.invoke, store.isOnline(thread.computerId), thread)
  if (!changes) return null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${say('Review changes')}: ${say('{0} lines added, {1} lines removed', { '0': changes.added, '1': changes.removed })}`}
      onPress={() => {
        tap()
        router.push({
          pathname: changes.screen,
          params: { id: latestStore().resolveChat(thread.computerId, thread.taskId) },
        })
      }}
      style={{ justifyContent: 'center', minHeight: 44, paddingHorizontal: space.xs }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.xs,
          minHeight: 32,
          paddingHorizontal: space.s,
          borderRadius: radius.control,
          ...(filled ? { backgroundColor: c.fill, paddingHorizontal: space.m } : null),
        }}
      >
        <T size={font.control} weight={filled ? '600' : '500'} tone="text2">
          {say('Review changes')}
        </T>
        {changes.added || changes.removed ? (
          <>
            <T size={font.caption} mono tone="ok">
              +{changes.added}
            </T>
            <T size={font.caption} mono tone="bad">
              −{changes.removed}
            </T>
          </>
        ) : null}
      </View>
    </Pressable>
  )
}
