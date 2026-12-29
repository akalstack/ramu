import { CutText } from './CutText'
import { ActionError } from './Screen'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { repeat } from '@ramu/shared/repeat'
import type { RamuMethods, ToolUpdate } from '@ramu/shared/api'
import {
  queuePlace,
  testDeviceFix,
  testDeviceSummary,
  type PlatformReadiness,
  type TestDeviceLease,
  type TestDeviceStartingPoint,
  type TestDeviceStatus,
  type TestPlatform,
} from '@ramu/shared/testDevices'
import { appControlHelp, appUpdateHelp, nextAppRelease, runtimeHelp } from '@ramu/shared/computerStatus'
import { openLink } from '../runtime/feedback'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Hint, ToggleRow } from './SettingRows'
import { Button, Card, Divider, SectionLabel, Sheet, T } from './ui'
import { SheetSlot } from './SheetSlot'
import { SheetGroup, SheetOption } from './SheetOptions'
import { LoadingLine } from './LoadingLine'
import { useHostChanges } from '../runtime/useHostChanges'
import { PickSheet } from './PickSheet'

type Status = ReturnType<RamuMethods['computer.status']>

/**
 * Settings → Computer for the selected computer: whether its macOS setup is done, and real-pointer drags. Whether a
 * thread may use it is the thread's access mode's call. Which paired devices share their screen with it is a permission,
 * so it lives in Hosts and phones. Installing the helper and granting macOS permissions need someone at that Mac, so
 * this page reports their state and leaves the steps to Ramu on the host.
 */
export function ComputerUseSettings({ hostId }: { hostId: string }) {
  const say = useSay()
  const store = useStore()
  const readOnly = store.computers.find((computer) => computer.id === hostId)?.access === 'viewer'
  const online = store.isOnline(hostId)
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const load = useCallback(async () => {
    try {
      const next = await store.invoke(hostId, 'computer.status')
      if (!live.current) return
      setStatus(next)
      setError('')
    } catch (reason) {
      if (live.current) setError(reason instanceof Error ? reason.message : String(reason))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [hostId, store.invoke] by design; the values it reads beyond these are current as of that run
  }, [hostId, store.invoke])
  useEffect(() => {
    setStatus(null)
    if (online) void load()
  }, [load, online])
  // Granted on that Mac while this page was up or the phone was away.
  useHostChanges(hostId, ['settings:changed'], () => void load())
  const act = async (work: () => Promise<unknown>) => {
    if (busy || readOnly) return false
    setBusy(true)
    try {
      await work()
      await load()
      return true
    } catch (reason) {
      Alert.alert(say('Computer use'), reason instanceof Error ? reason.message : String(reason))
      await load()
      return false
    } finally {
      if (live.current) setBusy(false)
    }
  }
  // A host that is down is said once, by the page.
  if (!online) return null
  if (!status && !error) return <LoadingLine style={{ margin: space.xl }} />
  if (!status)
    return (
      <T tone="bad" style={{ padding: space.xl }}>
        {error}
      </T>
    )
  return (
    <>
      <SectionLabel>{say('Computer use')}</SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        <View style={{ padding: space.l }}>
          <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
            {say(runtimeHelp(status))}
          </T>
        </View>
        {status.apps ? (
          <>
            <Divider inset={space.l} />
            <View style={{ padding: space.l }}>
              <T weight="500">{say('App control')}</T>
              <T size={font.caption} tone="text2" style={{ marginTop: 4, lineHeight: 18 }}>
                {say(appControlHelp(status))}
              </T>
            </View>
          </>
        ) : null}
        {status.appUpdate?.automatic !== undefined ? (
          <ToolUpdateRow
            title={say('Auto-update Open Computer Use')}
            tool="computer"
            update={status.appUpdate}
            disabled={busy || readOnly}
            busy={busy}
            onAutomatic={(on) => act(() => store.invoke(hostId, 'computer.setAppAutoUpdate', on))}
            onUpdate={() => void act(() => store.invoke(hostId, 'computer.installApps'))}
            onRollBack={() => void act(() => store.invoke(hostId, 'computer.rollBackApps'))}
          />
        ) : null}
        {status.apps?.available ? (
          <>
            <Divider inset={space.l} />
            <ToggleRow
              title={say('Let app drags use your real pointer')}
              help={say(
                status.globalPointer
                  ? 'On. Dragging in an app can move windows and select text, and it may move your pointer while the agent works.'
                  : 'Off. Drags stay inside the app and never move your pointer, but cannot move windows or select text.',
              )}
              value={status.globalPointer}
              disabled={busy || readOnly}
              onChange={(enabled) => act(() => store.invoke(hostId, 'computer.setGlobalPointer', enabled))}
            />
          </>
        ) : null}
        {status.apps?.available ? (
          <>
            <Divider inset={space.l} />
            <LockedUseRow hostId={hostId} />
          </>
        ) : null}
      </Card>
      <Hint>
        {say(
          'Threads use this computer the way their access mode says: at once in Full access, after your approval in other modes. Install the helper and allow Screen Recording and Accessibility in Ramu on that Mac.',
        )}
      </Hint>
      {error ? (
        <ActionError style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>{error}</ActionError>
      ) : null}
    </>
  )
}

/** A tool Ramu installed on that computer: what runs, what is next, and whether it moves there by itself. */
function ToolUpdateRow({
  title,
  tool,
  update,
  disabled,
  busy,
  onAutomatic,
  onUpdate,
  onRollBack,
}: {
  title: string
  tool: Parameters<typeof appUpdateHelp>[1]
  update: ToolUpdate
  disabled: boolean
  busy: boolean
  onAutomatic: (on: boolean) => unknown
  onUpdate: () => void
  onRollBack: () => void
}) {
  const say = useSay()
  const help = appUpdateHelp(update, tool)
  const next = nextAppRelease(update)
  const working = busy || update.phase === 'installing'
  return (
    <>
      <Divider inset={space.l} />
      <ToggleRow
        title={title}
        help={say(help.text, Object.fromEntries(help.values.map((value, at) => [at, say(value)])))}
        value={!!update.automatic}
        disabled={disabled}
        onChange={onAutomatic}
      />
      {/* An update macOS asks about needs someone at that Mac. */}
      {next && !update.approval ? (
        <Button
          title={say(working ? 'Updating…' : 'Update to {0}', { 0: next })}
          kind="secondary"
          size="sm"
          disabled={disabled || working}
          onPress={onUpdate}
          style={{ marginHorizontal: space.l, marginBottom: space.l }}
        />
      ) : !next && update.previousVersion ? (
        <Button
          title={say('Go back to {0}', { 0: update.previousVersion })}
          kind="secondary"
          size="sm"
          disabled={disabled || working}
          onPress={onRollBack}
          style={{ marginHorizontal: space.l, marginBottom: space.l }}
        />
      ) : null}
    </>
  )
}

/**
 * Working through the locked screen, as the desktop shows it. Turning it on or off installs into that Mac's sign-in and
 * asks for its administrator password, so the phone shows where it stands and leaves the change to that Mac.
 */
function LockedUseRow({ hostId }: { hostId: string }) {
  const say = useSay()
  const store = useStore()
  const [state, setState] = useState<ReturnType<RamuMethods['computer.lockedUse']> | null>(null)
  useEffect(() => {
    let current = true
    store.invoke(hostId, 'computer.lockedUse').then(
      (next) => current && setState(next),
      () => current && setState(null),
    )
    return () => {
      current = false
    }
  }, [hostId, store])
  if (!state) return null
  const installer = state.installer
  const stopped = !state.enabled && installer && !installer.running
  const help = state.enabled
    ? state.available
      ? state.components && state.components.installed !== state.components.current
        ? say(
            'On, with lock screen components from version {0}. To update them to {1}, unlock this Mac and turn this off and on again. macOS asks for the administrator password, and may ask for the permissions again.',
            { 0: state.components.installed, 1: state.components.current },
          )
        : say('On. The agent can keep working while this Mac is locked.')
      : say('On, but not ready: {0}', { 0: state.blockers[0] ?? state.stage })
    : installer?.running
      ? say('Enter the administrator password in the prompt on this Mac. It can open behind other windows.')
      : stopped && installer.error
        ? say('Setup stopped: {0}', { 0: installer.error })
        : stopped
          ? say('Almost done: {0}', { 0: state.blockers[0] ?? state.stage })
          : say('Off. The agent stops at the lock screen.')
  return (
    <ToggleRow
      title={say('Keep working while the screen is locked')}
      help={`${help} ${say('Change it in Ramu on that Mac. It asks for that Mac’s administrator password.')}`}
      value={state.enabled}
      disabled
      onChange={() => {}}
    />
  )
}

function Readiness({ title, value }: { title: string; value: PlatformReadiness }) {
  const say = useSay()
  return (
    <View style={{ padding: space.l, gap: 4 }}>
      <T weight="500">{value.unsupported ? title : `${title} · ${say(value.ready ? 'Ready' : 'Needs setup')}`}</T>
      {value.unsupported ? (
        <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
          {say(value.unsupported)}
        </T>
      ) : null}
      {value.missing.map((entry) => {
        const fix = testDeviceFix(entry.item)
        return (
          <View key={entry.item} style={{ gap: 4 }}>
            <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
              {say(entry.name)}: {entry.fix}
            </T>
            {fix?.kind === 'link' ? (
              <Button kind="ghost" title={say(fix.label)} onPress={() => void openLink(fix.url)} />
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/** A thread with a device, or one waiting for it, with Stop. */
function DeviceRow({
  title,
  detail,
  waiting,
  disabled,
  onStop,
  onSave,
}: {
  title: string
  detail: string
  waiting: boolean
  disabled: boolean
  onStop: () => void
  /** Keeps the device as its project's starting point; absent where it cannot be. */
  onSave?: () => void
}) {
  const say = useSay()
  return (
    <View style={{ padding: space.l, gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <View style={{ flex: 1, gap: 2 }}>
          <CutText>{title}</CutText>
          <CutText size={font.caption} tone="text2">
            {detail}
          </CutText>
        </View>
        <Button
          size="sm"
          kind="secondary"
          title={waiting ? say('Stop waiting') : say('Stop')}
          accessibilityLabel={say('Stop {0}', { 0: title })}
          disabled={disabled}
          onPress={onStop}
        />
      </View>
      {onSave ? (
        <Button size="sm" kind="secondary" title={say('Save as starting point')} disabled={disabled} onPress={onSave} />
      ) : null}
    </View>
  )
}

const PLATFORM_TITLE: Record<TestPlatform, string> = { ios: 'iOS Simulator', android: 'Android emulator' }

/**
 * Settings → Test devices on the selected computer, in the desktop page's order: the switch with its status line,
 * Set up (which runs on that computer), what each platform still needs, the threads holding or waiting for a device
 * with Stop, and the model a thread gets by default.
 */
export function TestDeviceSettings({ hostId }: { hostId: string }) {
  const say = useSay()
  const store = useStore()
  const readOnly = store.computers.find((computer) => computer.id === hostId)?.access === 'viewer'
  const online = store.isOnline(hostId)
  const [status, setStatus] = useState<TestDeviceStatus | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState<TestPlatform | null>(null)
  const [choosingCount, setChoosingCount] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const load = useCallback(async () => {
    try {
      const next = await store.invoke(hostId, 'testDevices.status')
      if (!live.current) return
      setStatus(next)
      setError('')
    } catch (reason) {
      if (live.current) setError(reason instanceof Error ? reason.message : String(reason))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [hostId, store.invoke] by design; the values it reads beyond these are current as of that run
  }, [hostId, store.invoke])
  useEffect(() => {
    setStatus(null)
    if (!online) return
    void load()
    // Threads take and give back devices while the page is open.
    return repeat(load, 10_000)
  }, [load, online])
  const act = async (work: () => Promise<unknown>) => {
    if (busy || readOnly) return false
    setBusy(true)
    let done = true
    try {
      await work()
    } catch (reason) {
      done = false
      if (live.current) setError(reason instanceof Error ? reason.message : String(reason))
    }
    await load()
    if (live.current) setBusy(false)
    return done
  }
  if (!online) return null
  if (!status) return error ? <Hint>{error}</Hint> : null
  const platforms = (['ios', 'android'] as const).filter(
    (platform) => status[platform].ready && status.models[platform].length,
  )
  const stop = (taskId: string) => void act(() => store.invoke(hostId, 'testDevices.stop', taskId))
  const save = (device: TestDeviceLease) =>
    Alert.alert(
      say('Save as starting point'),
      `${say(
        'New devices in this repository will open as a copy of {0}, with its apps, data and signed-in accounts. Any agent working in this repository can use those accounts. It replaces this repository’s earlier starting point on this platform.',
        { 0: device.name },
      )}\n\n${say('Saving takes the device from its thread, even if it fails. The thread can then open another one.')}`,
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Save'),
          onPress: () => void act(() => store.invoke(hostId, 'testDevices.saveStartingPoint', device.taskId)),
        },
      ],
    )
  const remove = (point: TestDeviceStartingPoint) =>
    Alert.alert(
      say('Remove this starting point?'),
      say('Its apps, data and signed-in accounts are deleted. New devices in this repository start clean.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Remove'),
          style: 'destructive',
          onPress: () =>
            void act(() => store.invoke(hostId, 'testDevices.removeStartingPoint', point.projectId, point.platform)),
        },
      ],
    )
  return (
    <>
      <Card style={{ marginHorizontal: space.l }}>
        <ToggleRow
          title={say('Let threads use test devices')}
          help={testDeviceSummary(status)
            .parts.map((part) => say(part.text, part.values))
            .join(' · ')}
          value={status.enabled}
          disabled={busy || readOnly}
          onChange={(enabled) => act(() => store.invoke(hostId, 'testDevices.setEnabled', enabled))}
        />
        {!status.installed ? (
          <>
            <Divider inset={space.l} />
            <View style={{ padding: space.l, gap: space.s }}>
              <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
                {say('Installs Simlock and agent-device in Ramu’s tools folder. No Homebrew, nothing system-wide.')}
              </T>
              <Button
                title={busy ? say('Setting up…') : say('Set up test devices')}
                disabled={busy || readOnly}
                onPress={() => void act(() => store.invoke(hostId, 'testDevices.setUp'))}
              />
            </View>
          </>
        ) : null}
      </Card>
      {status.installed ? (
        <>
          <SectionLabel>{say('Setup')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            <Readiness title={say(PLATFORM_TITLE.ios)} value={status.ios} />
            <Divider inset={space.l} />
            <Readiness title={say(PLATFORM_TITLE.android)} value={status.android} />
            {status.update?.automatic !== undefined ? (
              <ToolUpdateRow
                title={say('Auto-update Simlock and agent-device')}
                tool="testDevices"
                update={status.update}
                disabled={busy || readOnly}
                busy={busy}
                onAutomatic={(on) => act(() => store.invoke(hostId, 'testDevices.setAutoUpdate', on))}
                onUpdate={() => void act(() => store.invoke(hostId, 'testDevices.update'))}
                onRollBack={() => void act(() => store.invoke(hostId, 'testDevices.rollBack'))}
              />
            ) : null}
          </Card>
        </>
      ) : null}
      {status.inUse.length || status.waiting.length ? (
        <>
          <SectionLabel>{say('In use')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {status.inUse.map((entry, index) => (
              <View key={entry.taskId}>
                {index ? <Divider inset={space.l} /> : null}
                <DeviceRow
                  title={entry.name}
                  detail={
                    store.chats.find((chat) => chat.computerId === hostId && chat.taskId === entry.taskId)?.title ??
                    say('Held by a thread')
                  }
                  waiting={false}
                  disabled={busy || readOnly}
                  onStop={() => stop(entry.taskId)}
                  onSave={entry.canSave ? () => save(entry) : undefined}
                />
              </View>
            ))}
            {status.waiting.map((entry, index) => {
              const place = queuePlace(entry.position)
              return (
                <View key={entry.taskId}>
                  {index || status.inUse.length ? <Divider inset={space.l} /> : null}
                  <DeviceRow
                    title={say(PLATFORM_TITLE[entry.platform])}
                    detail={say(place.text, place.values)}
                    waiting
                    disabled={busy || readOnly}
                    onStop={() => stop(entry.taskId)}
                  />
                </View>
              )
            })}
          </Card>
        </>
      ) : null}
      {status.startingPoints?.length ? (
        <>
          <SectionLabel>{say('Starting points')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {status.startingPoints.map((point, index) => (
              <View key={`${point.platform}:${point.projectId}`}>
                {index ? <Divider inset={space.l} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <CutText>{point.projectName ?? say('Removed repository')}</CutText>
                    <T size={font.caption} tone="text2">
                      {point.name}
                    </T>
                    {point.stale ? (
                      <T size={font.caption} tone="text2" style={{ lineHeight: 18 }}>
                        {say('Cannot be used now: {0}. Threads get a new device instead.', { 0: point.stale })}
                      </T>
                    ) : null}
                  </View>
                  <Button
                    size="sm"
                    kind="secondary"
                    title={say('Remove')}
                    accessibilityLabel={say('Remove the starting point of {0}', {
                      0: point.projectName ?? say('Removed repository'),
                    })}
                    disabled={busy || readOnly}
                    onPress={() => remove(point)}
                  />
                </View>
              </View>
            ))}
          </Card>
          <Hint>{say('New devices in these repositories open as a copy.')}</Hint>
        </>
      ) : null}
      {platforms.length ? (
        <>
          <SectionLabel>{say('Defaults')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {platforms.map((platform, index) => (
              <View key={platform}>
                {index ? <Divider inset={space.l} /> : null}
                <SheetOption
                  title={say(platform === 'ios' ? 'iPhone or iPad' : 'Android device')}
                  trailing={
                    <T size={font.caption} tone="text2">
                      {status.defaults[platform] ?? ''}
                    </T>
                  }
                  onPress={() => setChoosing(platform)}
                />
              </View>
            ))}
          </Card>
          <Hint>{say('What a thread gets when it names no model.')}</Hint>
        </>
      ) : null}
      <SheetSlot>
        {choosing ? (
          <PickSheet open onClose={() => setChoosing(null)} title={say(PLATFORM_TITLE[choosing])}>
            <SheetGroup>
              {[...status.models[choosing]]
                .sort((a, b) => Number(b.kind === 'phone') - Number(a.kind === 'phone'))
                .map((model) => (
                  <SheetOption
                    key={model.name}
                    title={model.name}
                    selected={model.name === status.defaults[choosing]}
                    onPress={() => {
                      const platform = choosing
                      setChoosing(null)
                      void act(() =>
                        store.invoke(hostId, 'testDevices.setPreferences', {
                          [platform === 'ios' ? 'iosModel' : 'androidModel']: model.name,
                        }),
                      )
                    }}
                  />
                ))}
            </SheetGroup>
          </PickSheet>
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {choosingCount ? (
          <Sheet open onClose={() => setChoosingCount(false)} title={say('Devices at once')}>
            <SheetGroup>
              {[null, 1, 2, 3, 4, 5, 6].map((count) => (
                <SheetOption
                  key={String(count)}
                  title={count === null ? say('Automatic') : String(count)}
                  selected={status.maxRunning === count}
                  onPress={() => {
                    setChoosingCount(false)
                    void act(() => store.invoke(hostId, 'testDevices.setPreferences', { maxRunning: count }))
                  }}
                />
              ))}
            </SheetGroup>
          </Sheet>
        ) : null}
      </SheetSlot>
      {status.installed ? (
        <>
          <SectionLabel>{say('Devices')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            <ToggleRow
              title={say('Keep a spare device ready')}
              help={say(
                'The next thread gets its device in about half the time, but a spare simulator or emulator stays booted and holds memory.',
              )}
              value={status.keepWarm}
              disabled={busy || readOnly}
              onChange={(keep) => act(() => store.invoke(hostId, 'testDevices.setPreferences', { keepWarm: keep }))}
            />
            <Divider inset={space.l} />
            <SheetOption
              title={say('Devices at once')}
              trailing={
                <T size={font.caption} tone="text2">
                  {status.maxRunning === null ? say('Automatic') : String(status.maxRunning)}
                </T>
              }
              onPress={() => setChoosingCount(true)}
            />
            {!status.ios.unsupported ? (
              <>
                <Divider inset={space.l} />
                <ToggleRow
                  title={say('Slim iOS Simulators')}
                  help={say('Quicker to start and lighter on memory, without some system apps such as Safari.')}
                  value={status.slim}
                  disabled={busy || readOnly}
                  onChange={(slim) => act(() => store.invoke(hostId, 'testDevices.setPreferences', { slim }))}
                />
              </>
            ) : null}
          </Card>
        </>
      ) : null}
      {error ? (
        <ActionError style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>{error}</ActionError>
      ) : null}
    </>
  )
}
