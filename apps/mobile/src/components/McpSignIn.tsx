import { ActionError } from './Screen'
import { useState } from 'react'
import { Linking, View } from 'react-native'
import { useSay } from '../i18n'
import { messageOf, signInNeedsPaste } from '../runtime/customize'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { Button, T, TextField } from './ui'

/**
 * Signs the host in to a remote MCP server (or a connector's account on one) from the phone: the service's page opens
 * in the system browser, as the phone's other sign-ins do. When the page returns to the host's own address, which this
 * phone cannot open, the address it ended on is pasted here and the host finishes with the same one-time checks.
 */
export function McpSignIn({
  hostId,
  connectionId,
  label,
  disabled,
  said,
  waiting,
  onStarted,
  onDone,
}: {
  hostId: string
  connectionId: string
  /** The button's words, such as "Sign in to Linear". */
  label: string
  disabled?: boolean
  /** The failure the screen around it already explains, in the host's words, so it is not said twice. */
  said?: string
  /** Whether the host still waits for this sign-in, where the screen around it follows that. */
  waiting?: boolean
  /** Told once the sign-in began, and whether a page has to be opened for it. */
  onStarted?: (opened: boolean) => Promise<void>
  onDone: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [begun, setStage] = useState<'idle' | 'browser' | 'paste'>('idle')
  // Finished, declined or timed out on the host: there is nothing left to wait for here.
  const stage = waiting === false ? 'idle' : begun
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (reason) {
      setError(messageOf(reason))
    } finally {
      setBusy(false)
    }
  }
  const start = () =>
    run(async () => {
      const started = await store.invoke(hostId, 'mcpConnectors.signIn', connectionId)
      // Stored tokens still work: nothing to open.
      await onStarted?.(!!started)
      if (!started) return onDone()
      setAddress('')
      setStage(signInNeedsPaste(started.url) ? 'paste' : 'browser')
      await Linking.openURL(started.url)
    })
  const finish = () =>
    run(async () => {
      const done = await store.invoke(hostId, 'mcpConnectors.completeSignIn', connectionId, address.trim())
      if (!done) throw new Error(say('That address does not finish this sign-in. Sign in again and paste the new one.'))
      setStage('idle')
      onDone()
    })
  const cancel = () => {
    setStage('idle')
    setError('')
    void store.invoke(hostId, 'mcpConnectors.cancelSignIn', connectionId).catch(() => {})
  }
  return (
    <View style={{ gap: space.s }}>
      {stage === 'idle' ? (
        <View style={{ flexDirection: 'row' }}>
          <Button
            kind="secondary"
            title={busy ? say('Signing in…') : label}
            busy={busy}
            disabled={disabled}
            onPress={() => void start()}
          />
        </View>
      ) : (
        <>
          <T size={font.caption} tone="text2">
            {stage === 'paste'
              ? say('After you allow access, copy the address your browser ended on and paste it here.')
              : say('Finish signing in in your browser. This updates when it is done.')}
          </T>
          {stage === 'paste' ? (
            <TextField
              value={address}
              onChangeText={setAddress}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel={say('Address your browser ended on')}
              placeholder="http://localhost:…"
            />
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.s }}>
            {stage === 'paste' ? (
              <Button
                title={busy ? say('Signing in…') : say('Finish')}
                busy={busy}
                disabled={!address.trim()}
                onPress={() => void finish()}
              />
            ) : null}
            <Button kind="ghost" title={say('Cancel')} disabled={busy} onPress={cancel} />
          </View>
        </>
      )}
      {error && error !== said ? <ActionError size={font.caption}>{error}</ActionError> : null}
    </View>
  )
}
