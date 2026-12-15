import { ActionError } from './Screen'
import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { GitFork } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { Button, T } from './ui'

/**
 * Another thread edited the same file in this checkout during this turn, as on the desktop: both keep working, each
 * keeps only what it wrote, and moving this thread to its own worktree ends the overlap.
 */
export function CheckoutClashCard({ path, taskId, chat }: { path: string; taskId: string; chat: Chat }) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [error, setError] = useState('')
  const [moving, setMoving] = useState(false)
  const title =
    store.chats.find((other) => other.computerId === chat.computerId && other.taskId === taskId)?.title ??
    say('Another thread')
  const file = path.split(/[\\/]/).at(-1) ?? path
  const canMove = !!chat.sessionId && store.computers.find((pc) => pc.id === chat.computerId)?.access !== 'viewer'
  const move = async () => {
    setError('')
    setMoving(true)
    try {
      const started = await store.invoke(chat.computerId, 'threads.continueInWorktree', chat.sessionId!)
      router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(chat.computerId, started.taskId) } })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setMoving(false)
    }
  }
  return (
    <View style={{ gap: space.xs, paddingVertical: space.s }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <GitFork size={14} color={c.text2} />
        <T size={font.caption} tone="text2" style={{ flex: 1 }}>
          {say('“{0}” is also editing {1} in this checkout. Each thread keeps only its own changes.', {
            0: title,
            1: file,
          })}
        </T>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <Button
          size="sm"
          kind="ghost"
          title={say('Open thread')}
          onPress={() =>
            router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(chat.computerId, taskId) } })
          }
        />
        {canMove ? (
          <Button
            size="sm"
            kind="ghost"
            title={say('Move to a new worktree')}
            disabled={moving}
            onPress={() => void move()}
          />
        ) : null}
      </View>
      {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
    </View>
  )
}
