import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import { SvgXml } from 'react-native-svg'
import QRCode from 'qrcode'
import { ChevronDown, Link2 } from '../icons'
import { repeat } from '@ramu/shared/repeat'
import { osLine } from '@ramu/shared/deviceOs'
import { deviceRefusalText } from '@ramu/shared/deviceChanges'
import { missingPermissions, pairingExpiry, PERMISSION_LABEL } from '@ramu/shared/devicePermissions'
import { countdown, defaultPairUrl, pairBrowserLink, pairQrText } from '@ramu/shared/pairingOffer'
import type { NetworkStatus, PairingOffer } from '@ramu/shared/types'
import { shareContent } from '../runtime/feedback'
import { DeviceIcon } from '../components/DeviceIcon'
import { HostUnreachable } from '../components/HostUnreachable'
import { LinkedHosts } from '../components/LinkedHosts'
import { PermissionNeeded } from '../components/DevicePermissions'
import { Header, PageScrollView as ScrollView, Screen } from '../components/Screen'
import { Hint, RowLabel, TextRow } from '../components/SettingRows'
import { Button, Card, Divider, Row, SectionLabel, Segmented, T, iconRowDivider } from '../components/ui'
import { ago, useSay } from '../i18n'
import { deviceRows, devicesAccess, othersCount, type DeviceRow } from '../runtime/hostDevices'
import { goBackOrHome } from '../runtime/navigation'
import { correlationId } from '../runtime/correlationId'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, radius, space, useTheme } from '../theme'

type Role = 'owner' | 'viewer'
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The selected host's paired phones and computers, managed from this phone: who they are, when each was last seen,
 * rename, remove, remove the others, and connect a new one with a code. Needs full access and the host's Change
 * settings permission; without it the screen says so and asks for it. The host records every change and tells the
 * person there.
 */
export default function Devices() {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  // Stable across store changes: the polls below run on a timer, not again on every streamed update.
  const { invoke } = store
  const { c } = useTheme()
  const host = store.computers.find((computer) => computer.id === store.selected)
  const access = devicesAccess(host?.access, store.permissions[store.selected], Date.now())
  const [status, setStatus] = useState<NetworkStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const hostId = host?.id
  const online = host?.status === 'online'
  const call = useCallback(
    async (work: () => Promise<NetworkStatus>) => {
      try {
        setStatus(await work())
        setError(null)
      } catch (cause) {
        showError(message(cause))
      }
    },
    [setStatus],
  )
  useEffect(() => {
    if (!hostId || !online || access !== 'manage') return
    let live = true
    const load = () =>
      invoke(hostId, 'network.status').then(
        (next) => {
          if (!live) return
          setStatus(next)
          setError(null)
        },
        (cause) => live && setError(message(cause)),
      )
    void load()
    // Pairing finishes on the other device, so the list follows it while this screen is open.
    const stop = repeat(load, 2500)
    return () => {
      live = false
      stop()
    }
  }, [hostId, online, access, invoke])
  if (!host) return null
  const rows = status ? deviceRows(status) : []
  const others = othersCount(rows)
  const remove = (row: DeviceRow) =>
    Alert.alert(
      row.self ? say('Remove this device from {0}?', { 0: host.name }) : say('Remove {0}?', { 0: row.device.name }),
      row.self
        ? say('This device disconnects at once and must be paired again to reconnect.')
        : say('It stops working right away and must be paired again to reconnect.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove'),
          style: 'destructive',
          onPress: () => {
            if (!row.self) return void call(() => invoke(host.id, 'network.revoke', row.device.id))
            void invoke(host.id, 'network.revoke', row.device.id).then(
              () => void store.forget(host.id).finally(() => goBackOrHome(router)),
              (cause) => showError(message(cause)),
            )
          },
        },
      ],
    )
  const removeOthers = () =>
    Alert.alert(
      say('Remove {0} devices?', { 0: String(others) }),
      say(
        'Every other phone and computer paired with {0} stops working right away and must pair again. This device keeps working, and so do linked hosts.',
        { 0: host.name },
      ),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove all'),
          style: 'destructive',
          onPress: () => void call(() => invoke(host.id, 'network.revokeOthers')),
        },
      ],
    )
  return (
    <Screen bg="window">
      <Header modal title={say('Devices')} subtitle={host.name} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: space.xl * 2 }}>
        {!online && !status ? (
          <HostUnreachable
            hostId={host.id}
            message={say("{0} is not reachable, so its devices can't be shown.", { 0: host.name })}
          />
        ) : access === 'viewer' ? (
          <Hint>
            {say('This device has view-only access to {0}, so its devices are managed elsewhere.', { 0: host.name })}
          </Hint>
        ) : access === 'request' ? (
          <View style={{ padding: space.l, gap: space.m }}>
            <T tone="text2" size={font.control}>
              {say(
                'Connect and remove the devices paired with {0} from this device. The person there allows it once.',
                {
                  0: host.name,
                },
              )}
            </T>
            <PermissionNeeded computerId={host.id} permission="settings" />
          </View>
        ) : !online ? (
          <Hint>{say('Connect to {0} to manage its devices.', { 0: host.name })}</Hint>
        ) : error ? (
          <Hint>{error}</Hint>
        ) : !status ? (
          <Hint>{say('Checking this host…')}</Hint>
        ) : (
          <>
            <SectionLabel>{say('Connect a device')}</SectionLabel>
            {connecting ? (
              <PairCode hostId={host.id} name={status.discovery?.name} onDone={() => setConnecting(false)} />
            ) : (
              <Card style={{ marginHorizontal: space.l }}>
                <Row onPress={() => setConnecting(true)}>
                  <Link2 size={17} color={c.primary} />
                  <RowLabel
                    title={say('Connect a device…')}
                    help={say('Shows a QR code and a one-time code for a phone or computer to pair with {0}.', {
                      0: host.name,
                    })}
                  />
                </Row>
              </Card>
            )}
            <PairingRequests
              status={status}
              onAnswer={(requestId, answer, readsThreads = false) =>
                void call(() =>
                  answer === 'deny'
                    ? invoke(host.id, 'network.denyRequest', requestId)
                    : invoke(host.id, 'network.approveRequest', requestId, answer, readsThreads),
                )
              }
            />
            <SectionLabel>{say('Devices')}</SectionLabel>
            <Card style={{ marginHorizontal: space.l }}>
              {rows.map((row, index) => (
                <View key={row.device.id}>
                  {index ? <Divider {...iconRowDivider(34)} /> : null}
                  <DeviceLine
                    row={row}
                    open={open === row.device.id}
                    onToggle={() => setOpen(open === row.device.id ? null : row.device.id)}
                  />
                  {open === row.device.id ? (
                    <>
                      <TextRow
                        title={say('Name')}
                        help={say('How {0} lists it.', { 0: host.name })}
                        value={row.device.name}
                        maxLength={60}
                        onCommit={(name) =>
                          void call(() => invoke(host.id, 'network.renameDevice', row.device.id, name.trim() || null))
                        }
                      />
                      <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
                        <Button kind="destructive" title={say('Remove')} onPress={() => remove(row)} />
                      </View>
                    </>
                  ) : null}
                </View>
              ))}
              {!rows.length ? (
                <T tone="text2" size={font.control} style={{ padding: space.m }}>
                  {say('No devices paired yet.')}
                </T>
              ) : null}
            </Card>
            {others ? (
              <View style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
                <Button kind="secondary" title={say('Remove others')} onPress={removeOthers} />
              </View>
            ) : null}
            <Hint>
              {say('{0} shows each change made here. Permissions and how long devices stay paired are set there.', {
                0: host.name,
              })}
            </Hint>
            <LinkedHosts
              key={host.id}
              host={host}
              status={status}
              onChanged={() => call(() => invoke(host.id, 'network.status'))}
            />
          </>
        )}
      </ScrollView>
    </Screen>
  )
}

function DeviceLine({ row, open, onToggle }: { row: DeviceRow; open: boolean; onToggle: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const { device } = row
  const seen = device.lastSeenAt ? say('last seen {0}', { 0: ago(device.lastSeenAt) }) : say('never seen')
  const detail = [
    osLine(device.os),
    device.role === 'viewer'
      ? say('View only')
      : missingPermissions(device, Date.now()).length
        ? // Full access names what was held back from it, as the desktop does.
          say('Full access without {0}', {
            0: missingPermissions(device, Date.now())
              .map((permission) => say(PERMISSION_LABEL[permission]))
              .join(', '),
          })
        : say('Full access'),
    seen,
    // When it must pair again, in the row itself, as the desktop shows it.
    device.expiresAt
      ? (({ text, values, date }) =>
          date
            ? say(text, { 0: new Date(date).toLocaleDateString(undefined, { dateStyle: 'medium' }) })
            : say(text, values))(pairingExpiry(device.expiresAt, Date.now()))
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const name = row.self ? say('{0} (this device)', { 0: device.name }) : device.name
  return (
    <Row
      onPress={onToggle}
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${name}, ${detail}`}
      style={{ paddingVertical: space.m }}
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: radius.row,
          backgroundColor: c.fill,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <DeviceIcon os={device.os} name={device.name} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {/* A long name shortens on its own, so which row is this phone stays readable. */}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
          <T weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
            {device.name}
          </T>
          {row.self ? (
            <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 0 }}>
              {say('This device')}
            </T>
          ) : null}
        </View>
        <T size={font.caption} tone="text2" numberOfLines={2}>
          {detail}
        </T>
        {device.refused ? (
          <T size={font.caption} tone="need">
            {say(deviceRefusalText(device.refused), { 0: device.name })}
          </T>
        ) : null}
      </View>
      <ChevronDown size={16} color={c.text2} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
    </Row>
  )
}

/** Nearby devices asking to pair: allowed only when the six-digit number matches the one on the other screen. */
function PairingRequests({
  status,
  onAnswer,
}: {
  status: NetworkStatus
  onAnswer: (requestId: string, answer: Role | 'deny', readsThreads?: boolean) => void
}) {
  const say = useSay()
  if (!status.requests.length) return null
  return (
    <>
      <SectionLabel>{say('Asking to pair')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {status.requests.map((request, index) => (
          <View key={request.id} style={{ padding: space.l, gap: space.s }}>
            {index ? <Divider /> : null}
            <RowLabel
              title={
                request.kind === 'host'
                  ? say('{0} wants its agents to work here', { 0: request.name || say('A device') })
                  : request.name || say('A device')
              }
              help={
                request.viaAccount
                  ? say('Asked through your Ramu account. Allow it only if you just started this and it shows:')
                  : say('Allow it only if it shows:')
              }
            />
            {request.kind === 'host' ? (
              <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
                {say(
                  'Its agents could start threads here, up to the access you set for it, and read a thread here when given its link. They can’t list your threads or read your files.',
                )}
              </T>
            ) : null}
            <T mono weight="700" size={font.title} accessibilityLabel={request.code} style={{ letterSpacing: 3 }}>
              {request.code}
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
              {request.kind === 'host' ? (
                <Button size="sm" title={say('Allow')} onPress={() => onAnswer(request.id, 'owner', true)} />
              ) : (
                <>
                  <Button size="sm" title={say('Full access')} onPress={() => onAnswer(request.id, 'owner')} />
                  <Button
                    size="sm"
                    kind="secondary"
                    title={say('View only')}
                    onPress={() => onAnswer(request.id, 'viewer')}
                  />
                </>
              )}
              <Button size="sm" kind="ghost" title={say('Deny')} onPress={() => onAnswer(request.id, 'deny')} />
            </View>
          </View>
        ))}
      </Card>
    </>
  )
}

/**
 * A one-time code made on the host for a new device: a QR code another phone's camera opens, the code to type, and the
 * access it grants. Replaced when it runs out, followed until a device uses it, and withdrawn when closed.
 */
function PairCode({ hostId, name, onDone }: { hostId: string; name?: string; onDone: () => void }) {
  const say = useSay()
  const store = useStore()
  // Stable across store changes: the polls below run on a timer, not again on every streamed update.
  const { invoke } = store
  const [role, setRole] = useState<Role>('owner')
  const [offer, setOffer] = useState<PairingOffer | null>(null)
  const [joined, setJoined] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  const [qr, setQr] = useState('')
  // Why no code could be made, and how often the person asked again.
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  // One owner per screen, so its next code replaces only its own unused one on the host.
  const owner = useRef(correlationId()).current
  const expired = !!offer && offer.expiresAt <= now
  useEffect(() => {
    if (joined) return
    let live = true
    setOffer(null)
    setFailed(null)
    void invoke(hostId, 'network.pair', role, owner).then(
      (next) => live && setOffer(next),
      (cause) => live && setFailed(message(cause)),
    )
    return () => {
      live = false
    }
    // `expired` asks for a fresh code once the old one runs out.
  }, [hostId, role, owner, invoke, joined, expired, attempt])
  const offerId = offer?.offerId
  useEffect(() => {
    if (!offerId) return
    const timer = setInterval(() => {
      setNow(Date.now())
      void invoke(hostId, 'network.offer', offerId).then(
        (result) => {
          if (result.state === 'redeemed' && result.device) setJoined(result.device.name)
        },
        () => {},
      )
    }, 1500)
    return () => {
      clearInterval(timer)
      void invoke(hostId, 'network.cancelOffer', offerId).catch(() => {})
    }
  }, [hostId, offerId, invoke])
  const url = offer ? defaultPairUrl(offer.urls) : undefined
  const link = offer && url ? pairQrText(offer, url, name) : null
  const browserLink = offer && pairBrowserLink(offer, name)
  useEffect(() => {
    let live = true
    setQr('')
    if (link)
      void QRCode.toString(link, { type: 'svg', margin: 2 }).then(
        (svg) => live && setQr(svg),
        () => {},
      )
    return () => {
      live = false
    }
  }, [link])
  if (joined)
    return (
      <Card style={{ marginHorizontal: space.l }}>
        <View style={{ padding: space.l, gap: space.m }}>
          <T weight="600">{say('{0} is paired', { 0: joined })}</T>
          <Button kind="secondary" title={say('Done')} onPress={onDone} />
        </View>
      </Card>
    )
  return (
    <Card style={{ marginHorizontal: space.l }}>
      <View style={{ padding: space.l, gap: space.m, alignItems: 'stretch' }}>
        <Segmented<Role>
          value={role}
          onChange={setRole}
          options={[
            { key: 'owner', label: say('Full access') },
            { key: 'viewer', label: say('View only') },
          ]}
        />
        <View
          accessible
          accessibilityLabel={say('Pairing QR code')}
          style={{ alignSelf: 'center', backgroundColor: '#ffffff', borderRadius: radius.m, padding: space.s }}
        >
          {qr ? <SvgXml xml={qr} width={220} height={220} /> : <View style={{ width: 220, height: 220 }} />}
        </View>
        <T size={font.title} weight="600" selectable style={{ textAlign: 'center', letterSpacing: 2 }}>
          {offer?.code ?? '·····-·····'}
        </T>
        <T size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
          {offer
            ? say('Scan it with the other device’s camera, or type the code. A new one replaces it in {0}.', {
                0: countdown(offer.expiresAt, now),
              })
            : failed
              ? failed
              : say('Making a code…')}
        </T>
        {failed && !offer ? (
          // Without this the screen would wait on "Making a code…" for a code that is not coming.
          <Button kind="secondary" title={say('Try again')} onPress={() => setAttempt((count) => count + 1)} />
        ) : null}
        <View style={{ flexDirection: 'row', gap: space.s, justifyContent: 'center' }}>
          {link ? (
            <Button kind="secondary" title={say('Share link')} onPress={() => void shareContent({ message: link })} />
          ) : null}
          {browserLink ? (
            <Button
              kind="secondary"
              title={say('Browser link')}
              onPress={() => void shareContent({ message: browserLink })}
            />
          ) : null}
          <Button kind="ghost" title={say('Close')} onPress={onDone} />
        </View>
      </View>
    </Card>
  )
}
