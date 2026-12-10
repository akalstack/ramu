import { useSyncExternalStore } from 'react'
import { TOOL_CALLS_HIDDEN, toolCallDisplayOf, type ToolCallDisplay } from '@ramu/shared/chat/toolCallDisplay'
import { deviceStorage } from '../deviceStorage'

const KEY = 'ramu.tool-calls'

/** Whether threads show the agent's tool calls on this device. */
const toolCallDisplay = (): ToolCallDisplay => toolCallDisplayOf(deviceStorage.getItem(KEY))

/** Kept on the device, so every window of every host reads threads the same way at once. */
export function setToolCallDisplay(display: ToolCallDisplay) {
  if (display === 'hidden') deviceStorage.setItem(KEY, TOOL_CALLS_HIDDEN)
  else deviceStorage.removeItem(KEY)
}

const subscribe = (listener: () => void) => deviceStorage.subscribe((key) => key === KEY && listener())

export function useToolCallDisplay(): ToolCallDisplay {
  return useSyncExternalStore(subscribe, toolCallDisplay, toolCallDisplay)
}
