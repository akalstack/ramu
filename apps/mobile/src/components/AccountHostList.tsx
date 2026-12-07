import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { ListedHostInfo } from '@ramu/shared/account'
import { translate } from '@ramu/shared/i18n'
import { ChevronRight, Monitor } from '../icons'
import * as account from '../runtime/account'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { CONNECTING } from './AccountHosts'
import { Button, ConnectionDot, T } from './ui'

/**
 * The hosts listed on this phone's Ramu account, read again every few seconds while shown. `signedIn` stays undefined
 * until the first read, so nothing flickers in before it is known.
 */
export function useAccountHosts(): { signedIn: boolean | undefined; hosts: ListedHostInfo[] } {
  const [state, setState] = useState<{ signedIn: boolean | undefined; hosts: ListedHostInfo[] }>({
    signedIn: undefined,
    hosts: [],
  })
  useEffect(() => {
    let alive = true
    const read = async () => {
      const user = await account.accountUser().catch(() => null)
      if (!user) return alive && setState({ signedIn: false, hosts: [] })
      const hosts = await account.listedHosts().catch(() => null)
      if (alive) setState((current) => ({ signedIn: true, hosts: hosts ?? current.hosts }))
    }
    void read()
    const timer = setInterval(() => void read(), 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  return state
}

/**
 * Hosts on the Ramu account as rows, the way the desktop lists them: one this phone already uses opens it, and one it
 * does not connects with a tap (a host that asks first shows the number to allow there). Each such host reaches the
 * phone through its Ramu Link wherever the phone is, so the list does not depend on being on the same network.
 */
export function AccountHostList({
  hosts,
  includeSaved,
  onOpen,
  onPaired,
}: {
  hosts: ListedHostInfo[]
  /** Also list the hosts this phone already uses, which open instead of connecting. */
  includeSaved?: boolean
  onOpen?: (computerId: string) => void
  onPaired?: (name: string) => void
}) {
  const store = useStore()
  const { c } = useTheme()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const pairing = useRef<AbortController | null>(null)
  useEffect(() => () => pairing.current?.abort(), [])
  const saved = (host: ListedHostInfo) => store.computers.find((computer) => computer.hostId === host.hostKey)
  const shown = hosts.filter((host) => includeSaved || !saved(host))
  if (!shown.length) return null
  const add = async (host: ListedHostInfo) => {
    pairing.current?.abort()
    const controller = new AbortController()
    pairing.current = controller
    setBusy(host.id)
    setStatus('')
    try {
      await store.pairThroughAccount(
        host.name,
        host.id,
        (code) =>
          setStatus(
            host.trust === 'ask'
              ? t('Allow this phone on {name} when it shows {code}.', { name: host.name, code })
              : t(CONNECTING, { name: host.name, code }),
          ),
        controller.signal,
      )
      setStatus('')
      onPaired?.(host.name)
    } catch (reason) {
      if (!controller.signal.aborted) setStatus(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(null)
    }
  }
  return (
    <View style={{ gap: space.s }}>
      {shown.map((host) => {
        const computer = saved(host)
        const lastSeen = new Date(host.lastSeen).toLocaleString()
        return (
          <Pressable
            key={host.id}
            accessibilityRole="button"
            accessibilityLabel={host.name}
            disabled={!computer || !onOpen}
            onPress={() => computer && onOpen?.(computer.id)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              padding: space.m,
              minHeight: 56,
              borderRadius: radius.m,
              backgroundColor: c.fill,
            }}
          >
            <Monitor size={18} color={c.text2} />
            <View style={{ flex: 1, gap: 2 }}>
              <T weight="600" numberOfLines={1}>
                {host.name}
              </T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {computer ? <ConnectionDot status={computer.status} /> : null}
                <T size={font.caption} tone="text2" numberOfLines={2} style={{ flexShrink: 1 }}>
                  {computer
                    ? t('On your Ramu account · added on this phone')
                    : host.trust === 'ask'
                      ? t('Last seen {time} · asks before connecting', { time: lastSeen })
                      : t('Last seen {time} · connects without asking', { time: lastSeen })}
                </T>
              </View>
            </View>
            {computer ? (
              onOpen ? (
                <ChevronRight size={16} color={c.text2} />
              ) : null
            ) : (
              <Button
                kind="secondary"
                title={host.trust === 'ask' ? t('Pair') : t('Connect')}
                disabled={busy !== null}
                onPress={() => void add(host)}
              />
            )}
          </Pressable>
        )
      })}
      {status ? (
        <T size={font.caption} tone="text2" accessibilityLiveRegion="polite">
          {status}
        </T>
      ) : null}
    </View>
  )
}
