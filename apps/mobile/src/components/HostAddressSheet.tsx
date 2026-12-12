import { ActionError } from './Screen'
import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check } from '../icons'
import { learnedRoutes } from '@ramu/shared/hostProof'
import { hostOfUrl, networkName, routeSpeed } from '@ramu/shared/networkLabel'
import type { Computer } from '../runtime/types'
import { routeRefused, type ReviewRouteResult } from '../runtime/hostRoutes'
import { useStore } from '../runtime/store'
import { useSay, useT, fill } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Button, Sheet, T, TextField } from './ui'

/** Device-local recovery; the pairing credential and drafts stay bound to the same verified host. */
export function HostAddressSheet({ computer, onClose }: { computer: Computer; onClose: () => void }) {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const { reviewAddress, retry, automaticRoute } = useStore()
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
  const messages: Partial<Record<ReviewRouteResult, string>> = {
    unreachable: t.nearbyUnreachable,
    refused: t.nearbyRefused,
    mismatch: fill(t.nearbyMismatch, computer.name),
    unsupported: fill(t.nearbyUnsupported, computer.name),
  }
  const apply = async (target = address): Promise<void> => {
    if (pending.current || !target.trim()) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError(null)
    try {
      const result = await reviewAddress(computer.id, target.trim(), controller.signal)
      if (!mounted.current || controller.signal.aborted) return
      if (result === 'moved' || result === 'unchanged') {
        if (result === 'unchanged' && computer.status !== 'online') retry(computer.id)
        onClose()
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
  // An address the switch would refuse is not offered.
  const routes = learnedRoutes([computer.address, ...(computer.routes ?? [])])
    .filter((route) => !routeRefused(computer.address, route))
    .sort((a, b) => routeSpeed(a) - routeSpeed(b))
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
        <TextField
          label={say('Or enter another address')}
          value={address}
          disabled={busy}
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
        />
        {error ? <ActionError size={font.caption}>{error}</ActionError> : null}
        <Button
          size="lg"
          title={busy ? t.nearbyChecking : fill(t.nearbyUseAddress, computer.name)}
          disabled={busy || !address.trim()}
          onPress={() => void apply()}
        />
      </View>
    </Sheet>
  )
}
