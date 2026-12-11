// A hardware keyboard on a tablet sends from the message box as on the desktop, through the Ramu-owned `RamuKeys` native
// module: Enter sends, Command-Enter (Ctrl-Enter on Android) takes the alternate send, and Shift-Enter starts a new line.
// Builds made before the module existed keep Enter as a new line.
import { useEffect, useRef, type RefObject } from 'react'
import { findNodeHandle, Platform } from 'react-native'
import { requireOptionalNativeModule } from 'expo'

interface RamuKeysNative {
  watch(tag: number): Promise<boolean>
  addListener(event: 'onKey', listener: (event: { command?: unknown }) => void): { remove(): void }
}

const nativeModule = (): RamuKeysNative | null =>
  Platform.OS === 'web' ? null : requireOptionalNativeModule<RamuKeysNative>('RamuKeys')

/** Which send a key asks for; anything malformed from the native side is the plain send. */
export const keySend = (event: { command?: unknown } | null | undefined): 'send' | 'alternate' =>
  event?.command === true ? 'alternate' : 'send'

/** Runs `onSend` for Enter and `onAlternate` for Command-Enter while `input` is the field being edited. */
export function useHardwareSendKeys(
  input: RefObject<{ isFocused(): boolean } | null>,
  onKey: (send: 'send' | 'alternate') => void,
) {
  const handler = useRef(onKey)
  handler.current = onKey
  useEffect(() => {
    const native = nativeModule()
    if (!native) return
    // findNodeHandle reads the mounted field's tag; the field is mounted by the time effects run.
    const tag = input.current ? findNodeHandle(input.current as never) : null
    if (typeof tag === 'number') void native.watch(tag).catch(() => {})
    const subscription = native.addListener('onKey', (event) => {
      if (input.current?.isFocused()) handler.current(keySend(event))
    })
    return () => subscription.remove()
  }, [input])
}
