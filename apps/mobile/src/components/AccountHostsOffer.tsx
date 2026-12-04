import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import type { ListedHostInfo } from '@ramu/shared/account'
import { translate } from '@ramu/shared/i18n'
import * as account from '../runtime/account'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { CONNECTING } from './AccountHosts'
import { RowLabel } from './SettingRows'
import { Button, Card, Divider, Row, T } from './ui'

/**
 * Hosts on this phone's Ramu account that it does not use yet, beside the nearby ones, as the desktop lists them
 * under Hosts you use: a host that lets the account in connects with one tap, and one that asks shows its code to
 * allow there. Nothing shows without an account or when every listed host is already added.
 */
export function AccountHostsOffer() {
  const store = useStore()
  const t = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const [hosts, setHosts] = useState<ListedHostInfo[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const pairing = useRef<AbortController | null>(null)
  useEffect(() => {
    let alive = true
    const read = async () => {
      if (!(await account.accountUser().catch(() => null))) return alive && setHosts([])
      const listed = await account.listedHosts().catch(() => null)
      if (alive && listed) setHosts(listed)
    }
    void read()
    const timer = setInterval(() => void read(), 5000)
    return () => {
      alive = false
      clearInterval(timer)
      pairing.current?.abort()
    }
  }, [])
  const missing = hosts.filter((host) => !store.computers.some((computer) => computer.hostId === host.hostKey))
  if (!missing.length) return null
  const add = async (host: ListedHostInfo) => {
    pairing.current?.abort()
    const controller = new AbortController()
    pairing.current = controller
    setBusy(true)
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
      setStatus(t('Paired with {name}.', { name: host.name }))
    } catch (reason) {
      if (!controller.signal.aborted) setStatus(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: space.s }}>
      <T size={font.caption} tone="muted" weight="600">
        {t('On your Ramu account')}
      </T>
      <Card>
        {missing.map((host, index) => (
          <View key={host.id}>
            {index ? <Divider inset={space.l} /> : null}
            <Row style={{ paddingVertical: space.m }}>
              <RowLabel
                title={host.name}
                help={
                  host.trust === 'ask'
                    ? t('Last seen {time} · asks before connecting', { time: new Date(host.lastSeen).toLocaleString() })
                    : t('Last seen {time} · connects without asking', {
                        time: new Date(host.lastSeen).toLocaleString(),
                      })
                }
              />
              <Button
                kind="secondary"
                title={host.trust === 'ask' ? t('Pair') : t('Connect')}
                disabled={busy}
                onPress={() => void add(host)}
              />
            </Row>
          </View>
        ))}
      </Card>
      {status ? (
        <T size={font.caption} tone="muted">
          {status}
        </T>
      ) : null}
    </View>
  )
}
