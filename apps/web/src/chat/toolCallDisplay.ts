import { useCallback, useSyncExternalStore } from 'react'
import {
  CHAT_TOOL_CALLS_SHOWN,
  TOOL_CALLS_HIDDEN,
  chatToolCallDisplayOf,
  toolCallDisplayOf,
  type ToolCallDisplay,
  type ToolCallScope,
} from '@ramu/shared/chat/toolCallDisplay'
import { deviceStorage } from '../deviceStorage'

/** Threads keep the key older versions wrote, so what a person chose before chats had their own is theirs for threads. */
const THREADS_KEY = 'ramu.tool-calls'
/** Chats' own key. Older versions never read it, and without it chats hide tool calls. */
const CHATS_KEY = 'ramu.tool-calls.chats'

const keyOf = (scope: ToolCallScope) => (scope === 'chats' ? CHATS_KEY : THREADS_KEY)

/** Whether chats or threads show the agent's tool calls on this device. */
export const readToolCallDisplay = (scope: ToolCallScope): ToolCallDisplay =>
  scope === 'chats'
    ? chatToolCallDisplayOf(deviceStorage.getItem(CHATS_KEY))
    : toolCallDisplayOf(deviceStorage.getItem(THREADS_KEY))

/** Kept on the device, so every window of every host reads chats, and threads, the same way at once. */
export function setToolCallDisplay(scope: ToolCallScope, display: ToolCallDisplay) {
  const key = keyOf(scope)
  if (scope === 'chats') {
    if (display === 'shown') deviceStorage.setItem(key, CHAT_TOOL_CALLS_SHOWN)
    else deviceStorage.removeItem(key)
  } else if (display === 'hidden') deviceStorage.setItem(key, TOOL_CALLS_HIDDEN)
  else deviceStorage.removeItem(key)
}

export function useToolCallDisplay(scope: ToolCallScope): ToolCallDisplay {
  const subscribe = useCallback(
    (listener: () => void) => deviceStorage.subscribe((key) => key === keyOf(scope) && listener()),
    [scope],
  )
  const read = useCallback(() => readToolCallDisplay(scope), [scope])
  return useSyncExternalStore(subscribe, read, read)
}
