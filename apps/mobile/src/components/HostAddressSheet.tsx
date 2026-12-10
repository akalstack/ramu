import { useEffect, useRef, useState } from 'react'
import { Alert, Pressable, Switch, TextInput, View } from 'react-native'
import { Check } from '../icons'
import { learnedRoutes } from '@ramu/shared/hostProof'
import { hostOfUrl, networkName, routeEncrypted, routeSpeed } from '@ramu/shared/networkLabel'
import type { ReviewAddressResult } from '@ramu/shared/api'
import type { Computer } from '../runtime/types'
import { useStore } from '../runtime/store'
import { useSay, useT, fill } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Button, Sheet, T } from './ui'

/** Asks before a host paired over an encrypted route moves to the plain local network; resolves with the answer. */
export function confirmPlainLan(say: ReturnType<typeof useSay>, name: string): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      say('Use the local network for {0}?', { 0: name }),
      say(
        'It is the fastest route, but Ramu does not encrypt it: others on this Wi-Fi could read what is sent. Ramu will then use it on its own whenever it answers.',
      ),
      [
        { text: say('Cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: say('Use local network'), onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  )
}

/** Device-local recovery; the pairing credential and drafts stay bound to the same verified host. */
export function HostAddressSheet({ computer, onClose }: { computer: Computer; onClose: () => void }) {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const { reviewAddress, retry, automaticRoute, setPlainLan } = useStore()
  const [address, setAddress] = useState(computer.address)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pending.current?.abort()
    }
  }, [])
  const messages: Partial<Record<ReviewAddressResult, string>> = {
    unreachable: t.nearbyUnreachable,
    mismatch: fill(t.nearbyMismatch, computer.name),
    unsupported: fill(t.nearbyUnsupported, computer.name),
  }
  const apply = async (target = address, allowPlain = false): Promise<void> => {
    if (pending.current || !target.trim()) return
    // Leaving an encrypted route for the plain local network asks first, once for this host; nothing is checked before.
    const plain = /^http:\/\//i.test(target.trim()) || !/^[a-z]+:\/\//i.test(target.trim())
    if (
      !allowPlain &&
      !computer.plainLan &&
      routeEncrypted(computer.address) &&
      plain &&
      !routeEncrypted(target.trim())
    )
      return (await confirmPlainLan(say, computer.name)) && mounted.current ? apply(target, true) : undefined
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError(null)
    try {
      const result = await reviewAddress(computer.id, target.trim(), controller.signal, { allowPlain })
      if (!mounted.current || controller.signal.aborted) return
      if (result === 'moved' || result === 'unchanged') {
        if (result === 'unchanged' && computer.status !== 'online') retry(computer.id)
        onClose()
      } else if (result === 'insecure' && !allowPlain) {
        // Leaving an encrypted route for the plain local network asks once for this host, then switches.
        if ((await confirmPlainLan(say, computer.name)) && mounted.current && !controller.signal.aborted) {
          pending.current = null
          return await apply(target, true)
        }
      } else setError(messages[result] ?? t.nearbyUnreachable)
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted)
        setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      pending.current = null
      if (mounted.current) setBusy(false)
    }
  }
  const automatic = computer.routeMode !== 'manual'
  const routes = learnedRoutes([computer.address, ...(computer.routes ?? [])]).sort(
    (a, b) => routeSpeed(a) - routeSpeed(b),
  )
  return (
    <Sheet
      open
      onClose={() => {
        pending.current?.abort()
        onClose()
      }}
      title={say('Switch network')}
    >
      <View style={{ padding: space.l, gap: space.m }}>
        <T tone="text2" size={font.caption}>
          {say('Both devices must be on the network you pick. Ramu checks it is the same host before switching.')}
        </T>
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ selected: automatic, disabled: busy }}
          disabled={busy}
          onPress={() => {
            automaticRoute(computer.id)
            onClose()
          }}
          style={{
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            paddingHorizontal: space.m,
            backgroundColor: c.fill,
            borderRadius: radius.m,
          }}
        >
          <View style={{ flex: 1 }}>
            <T>{say('Automatic')}</T>
            <T size={font.caption} tone="text2" numberOfLines={2}>
              {say('The fastest that answers: local network, then VPN, then Ramu Link.')}
            </T>
          </View>
          {automatic ? <Check size={18} color={c.accent} /> : null}
        </Pressable>
        <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <View style={{ flex: 1 }}>
            <T>{say('Use local network')}</T>
            <T size={font.caption} tone="text2" numberOfLines={2}>
              {say(
                'It is the fastest route, but Ramu does not encrypt it: others on this Wi-Fi could read what is sent. Ramu will then use it on its own whenever it answers.',
              )}
            </T>
          </View>
          <Switch
            accessibilityLabel={say('Use local network')}
            value={computer.plainLan !== false}
            disabled={busy}
            onValueChange={(enabled) => setPlainLan(computer.id, enabled)}
          />
        </View>
        {routes.map((route) => (
          <Pressable
            key={route}
            accessibilityRole="radio"
            accessibilityState={{ selected: !automatic && computer.address === route, disabled: busy }}
            disabled={busy}
            onPress={() => {
              setAddress(route)
              setError(null)
              void apply(route)
            }}
            style={{
              minHeight: 52,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.s,
              paddingHorizontal: space.m,
              backgroundColor: c.fill,
              borderRadius: radius.m,
            }}
          >
            <View style={{ flex: 1 }}>
              <T>{say(networkName(hostOfUrl(route)))}</T>
              <T mono size={font.caption} tone="text2" numberOfLines={1}>
                {hostOfUrl(route)}
              </T>
            </View>
            {computer.address === route ? (
              automatic ? (
                <T size={font.caption} tone="text2">
                  {say('In use')}
                </T>
              ) : (
                <Check size={18} color={c.accent} />
              )
            ) : null}
          </Pressable>
        ))}
        <T size={font.caption} tone="text2">
          {say('Or enter another address')}
        </T>
        <TextInput
          value={address}
          editable={!busy}
          accessibilityLabel={t.pairAddress}
          onChangeText={(value) => {
            setAddress(value)
            setError(null)
          }}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={200}
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={() => void apply()}
          style={{
            minHeight: 48,
            color: c.text,
            backgroundColor: c.fill,
            borderRadius: radius.m,
            padding: space.m,
            fontSize: font.body,
          }}
        />
        {error ? (
          <T tone="bad" size={font.caption} accessibilityRole="alert">
            {error}
          </T>
        ) : null}
        <Button
          title={busy ? t.nearbyChecking : fill(t.nearbyUseAddress, computer.name)}
          disabled={busy || !address.trim()}
          onPress={() => void apply()}
        />
      </View>
    </Sheet>
  )
}
