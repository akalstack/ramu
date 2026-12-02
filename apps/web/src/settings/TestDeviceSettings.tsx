import { useCallback, useContext, useEffect, useState } from 'react'
import { LocalInlineAction } from '../components/inline-action'
import { Check, ChevronDown, CircleCheck, Copy, Hourglass, Smartphone, TriangleAlert } from 'lucide-react'
import {
  queuePlace,
  testDeviceFix,
  testDeviceSummary,
  type PlatformReadiness,
  type TestDeviceLease,
  type TestDeviceStartingPoint,
  type TestDeviceStatus,
  type TestDeviceWaiting,
  type TestPlatform,
} from '@ramu/shared/testDevices'
import { SettingsGroupTitle, SettingsLabel, SettingsRow } from '@/components/settings-row'
import { Button } from '@/components/desktop-button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Switch } from '@/components/ui/switch'
import { Dialog, Dropdown } from '../Menu'
import { formatLocale, t, useLanguage } from '../i18n'
import { ownHostId } from '../hosts'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { floatLiveView } from '../liveView/liveViewStore'
import { useHostSelection } from '../workspace/HostSelection'
import { useComputers } from '../workspace/computers'
import { useWorkspace } from '../workspace/workspace'
import { SettingsScopeContext, useRemembered } from './SettingsScope'
import { SETTINGS_FORM_CLASS } from './constants'

const PLATFORM_TITLE: Record<TestPlatform, string> = { ios: 'iOS Simulator', android: 'Android emulator' }

function Status({ ready }: { ready: boolean }) {
  return (
    <span
      className={`inline-flex flex-none items-center gap-1 text-caption ${ready ? 'text-[var(--ok)]' : 'text-warn'}`}
    >
      {ready ? <CircleCheck size={13} aria-hidden /> : <TriangleAlert size={13} aria-hidden />}
      {ready ? t('Ready') : t('Needs setup')}
    </span>
  )
}

/** The terminal form of a fix Ramu can also run, so it can be pasted into a shell of the person's own. */
function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="ghost"
      size="xs"
      title={command}
      onClick={() =>
        void navigator.clipboard.writeText(command).then(() => {
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1500)
        })
      }
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      {copied ? t('Copied') : t('Copy command')}
    </Button>
  )
}

/** One platform's part of the checklist: one line when the host cannot run it, Ready, or each missing item with its fix. */
function Checklist({ platform, value }: { platform: TestPlatform; value: PlatformReadiness }) {
  const title = t(PLATFORM_TITLE[platform])
  if (value.unsupported)
    return (
      <SettingsRow>
        <SettingsLabel title={title} help={t(value.unsupported)} />
      </SettingsRow>
    )
  if (!value.missing.length)
    return (
      <SettingsRow>
        <SettingsLabel title={title} />
        <Status ready />
      </SettingsRow>
    )
  return (
    <>
      {value.missing.map((entry) => {
        const fix = testDeviceFix(entry.item)
        return (
          <SettingsRow key={entry.item}>
            <SettingsLabel title={`${title} · ${t(entry.name)}`} help={entry.fix} />
            <span className="flex flex-none items-center gap-1">
              {fix?.kind === 'command' && <CopyCommand command={fix.command} />}
              {fix?.kind === 'link' && (
                <Button variant="ghost" size="xs" onClick={() => window.open(fix.url, '_blank', 'noopener')}>
                  {t(fix.label)}
                </Button>
              )}
              <Status ready={false} />
            </span>
          </SettingsRow>
        )
      })}
    </>
  )
}

/** A thread with a device, or waiting for one: what it is, the thread (opens it), and Watch and Stop. */
function InUse({
  hostId,
  taskId,
  title,
  detail,
  waiting,
  readOnly,
  onLeave,
  onStop,
  onSave,
}: {
  hostId: string
  taskId: string
  title: string
  detail: string
  waiting: boolean
  readOnly: boolean
  /** Closes Settings to show the thread; absent while Settings has unsaved changes. */
  onLeave?: () => void
  onStop: () => void
  /** Keeps the device as its project's starting point; absent where it cannot be. */
  onSave?: () => void
}) {
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const computers = useComputers()
  // Only the window's own host has its threads loaded here; another host's thread is named generically.
  const thread = hostId === computers?.current ? ws.task(taskId)?.title : undefined
  const leave = (then: () => void) => {
    then()
    onLeave?.()
  }
  return (
    <SettingsRow className="gap-3!">
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {waiting ? (
          <Hourglass size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        ) : (
          <Smartphone size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        )}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-control">{title}</span>
          <span className="truncate text-caption text-muted-foreground">
            {onLeave ? (
              <LocalInlineAction tone="muted" onClick={() => leave(() => select(hostId, { kind: 'task', taskId }))}>
                {thread ?? t('Open thread')}
              </LocalInlineAction>
            ) : (
              (thread ?? t('Held by a thread'))
            )}
            {` · ${detail}`}
          </span>
        </span>
      </span>
      <span className="flex flex-none items-center gap-1">
        {!waiting && onLeave && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => leave(() => floatLiveView(hostId, taskId, { kind: 'device' }))}
          >
            {t('Watch')}
          </Button>
        )}
        {onSave && (
          <Button variant="ghost" size="xs" disabled={readOnly} onClick={onSave}>
            {t('Save as starting point')}
          </Button>
        )}
        <Button variant="ghost" size="xs" disabled={readOnly} onClick={onStop}>
          {waiting ? t('Stop waiting') : t('Stop')}
        </Button>
      </span>
    </SettingsRow>
  )
}

const minutes = (since: number) => Math.max(1, Math.round((Date.now() - since) / 60_000))

/**
 * Settings → Test devices on one host: the switch and a status line first, setup as a checklist, the threads holding
 * or waiting for a device, the model a thread gets by default, and Advanced folded. The page checks again whenever
 * Ramu regains focus, so installing Xcode or the Android SDK elsewhere shows up without a refresh.
 */
function TestDeviceSettings({
  hostId,
  readOnly,
  onLeave,
}: {
  hostId: string
  readOnly: boolean
  onLeave?: () => void
}) {
  useLanguage()
  const [status, setStatus] = useRemembered<TestDeviceStatus | null>(`testDevices.status:${hostId}`, null)
  const [error, setError] = useState<string | null>(null)
  const [settingUp, setSettingUp] = useState(false)
  const [saving, setSaving] = useState<TestDeviceLease | null>(null)
  const [removing, setRemoving] = useState<TestDeviceStartingPoint | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const load = useCallback(
    () =>
      invokeOn(hostId, 'testDevices.status').then(
        (next) => {
          setStatus(next)
          setError(null)
        },
        (cause) => setError(errorText(cause)),
      ),
    [hostId, setStatus],
  )
  useEffect(() => {
    void load()
    const again = () => void load()
    window.addEventListener('focus', again)
    // Threads take and give back devices while the page is open.
    const timer = window.setInterval(again, 10_000)
    return () => {
      window.removeEventListener('focus', again)
      window.clearInterval(timer)
    }
  }, [load])
  const call = (work: Promise<unknown>) => void work.then(load, (cause) => setError(t(errorText(cause))))
  const setUp = () => {
    setSettingUp(true)
    setError(null)
    invokeOn(hostId, 'testDevices.setUp')
      .then(load, (cause) => setError(t(errorText(cause))))
      .finally(() => setSettingUp(false))
  }
  /** Runs what a dialog asked about; a failure stays in it, next to what it was for. */
  const confirm = (work: Promise<unknown>, close: () => void) => {
    setBusy(true)
    setFailed(null)
    void work
      .then(close, (cause) => setFailed(t(errorText(cause))))
      .finally(() => {
        setBusy(false)
        void load()
      })
  }
  const summary = status ? testDeviceSummary(status) : null
  const stop = (taskId: string) => call(invokeOn(hostId, 'testDevices.stop', taskId))
  const lease = (entry: TestDeviceLease) => (
    <InUse
      key={entry.taskId}
      hostId={hostId}
      taskId={entry.taskId}
      title={entry.name}
      detail={t('{0} min', { 0: minutes(entry.since) })}
      waiting={false}
      readOnly={readOnly}
      onLeave={onLeave}
      onStop={() => stop(entry.taskId)}
      onSave={
        entry.canSave
          ? () => {
              setFailed(null)
              setSaving(entry)
            }
          : undefined
      }
    />
  )
  const waiting = (entry: TestDeviceWaiting) => {
    const place = queuePlace(entry.position)
    return (
      <InUse
        key={entry.taskId}
        hostId={hostId}
        taskId={entry.taskId}
        title={t(PLATFORM_TITLE[entry.platform])}
        detail={t(place.text, place.values)}
        waiting
        readOnly={readOnly}
        onLeave={onLeave}
        onStop={() => stop(entry.taskId)}
      />
    )
  }
  const platforms = (['ios', 'android'] as const).filter(
    (platform) => status?.[platform].ready && status.models[platform].length,
  )
  return (
    <div className={SETTINGS_FORM_CLASS}>
      {/* Not a host preference: it is turned on with its own call, so the row names no setting path. */}
      <SettingsRow className="settings-toggle">
        <SettingsLabel
          title={t('Let agents use test devices')}
          help={
            summary
              ? summary.parts.map((part) => t(part.text, part.values)).join(' · ')
              : t('Each thread gets a fresh iOS Simulator or Android emulator of its own to check the app it built.')
          }
        />
        <Switch
          checked={!!status?.enabled}
          disabled={readOnly || !status}
          aria-label={t('Let agents use test devices')}
          onCheckedChange={(checked) => call(invokeOn(hostId, 'testDevices.setEnabled', checked))}
        />
      </SettingsRow>
      {status && !status.installed && (
        <SettingsRow>
          <SettingsLabel
            title={t('Set up test devices')}
            help={t('Installs Simlock and agent-device in Ramu’s tools folder. No Homebrew, nothing system-wide.')}
          />
          <span className="flex flex-none items-center gap-1">
            <CopyCommand command={status.setupCommand} />
            <Button size="xs" disabled={readOnly || settingUp} onClick={setUp}>
              {settingUp ? t('Setting up…') : t('Set up')}
            </Button>
          </span>
        </SettingsRow>
      )}
      {error && (
        <p role="alert" className="m-0 mb-4 text-caption text-bad">
          {error}
        </p>
      )}
      {status?.installed && (
        <section aria-label={t('Setup')}>
          <SettingsGroupTitle>{t('Setup')}</SettingsGroupTitle>
          <Checklist platform="ios" value={status.ios} />
          <Checklist platform="android" value={status.android} />
        </section>
      )}
      {status && (status.inUse.length > 0 || status.waiting.length > 0) && (
        <section aria-label={t('In use')}>
          <SettingsGroupTitle>{t('In use')}</SettingsGroupTitle>
          {status.inUse.map(lease)}
          {status.waiting.map(waiting)}
        </section>
      )}
      {!!status?.startingPoints?.length && (
        <section aria-label={t('Starting points')}>
          <SettingsGroupTitle>{t('Starting points')}</SettingsGroupTitle>
          {status.startingPoints.map((point) => (
            <SettingsRow key={`${point.platform}:${point.projectId}`}>
              <SettingsLabel
                title={`${point.projectName ?? t('Removed project')} · ${point.name}`}
                help={
                  point.stale
                    ? t('Cannot be used now: {0}. Threads get a new device instead.', { 0: point.stale })
                    : t('Saved {0}. New devices in this project open as a copy.', {
                        0: new Date(point.savedAt).toLocaleDateString(formatLocale()),
                      })
                }
              />
              <Button
                variant="ghost"
                size="xs"
                disabled={readOnly}
                aria-label={t('Remove the starting point of {0}', { 0: point.projectName ?? t('Removed project') })}
                onClick={() => {
                  setFailed(null)
                  setRemoving(point)
                }}
              >
                {t('Remove')}
              </Button>
            </SettingsRow>
          ))}
        </section>
      )}
      {saving && (
        <Dialog
          title={t('Save as starting point')}
          confirmLabel={busy ? t('Saving…') : t('Save')}
          busy={busy}
          error={failed}
          onCancel={() => setSaving(null)}
          onConfirm={() =>
            confirm(invokeOn(hostId, 'testDevices.saveStartingPoint', saving.taskId), () => setSaving(null))
          }
        >
          <p>
            {t(
              'New devices in this project will open as a copy of {0}, with its apps, data and signed-in accounts. Any agent working in this project can use those accounts. It replaces this project’s earlier starting point on this platform.',
              { 0: saving.name },
            )}
          </p>
          <p>{t('Saving takes the device from its thread, even if it fails. The thread can then open another one.')}</p>
        </Dialog>
      )}
      {removing && (
        <Dialog
          title={t('Remove this starting point?')}
          confirmLabel={t('Remove')}
          danger
          busy={busy}
          error={failed}
          onCancel={() => setRemoving(null)}
          onConfirm={() =>
            confirm(invokeOn(hostId, 'testDevices.removeStartingPoint', removing.projectId, removing.platform), () =>
              setRemoving(null),
            )
          }
        >
          <p>{t('Its apps, data and signed-in accounts are deleted. New devices in this project start clean.')}</p>
        </Dialog>
      )}
      {status && platforms.length > 0 && (
        <section aria-label={t('Defaults')}>
          <SettingsGroupTitle>{t('Defaults')}</SettingsGroupTitle>
          {platforms.map((platform) => (
            <SettingsRow key={platform}>
              <SettingsLabel
                title={t(platform === 'ios' ? 'iPhone or iPad' : 'Android device')}
                help={t('What a thread gets when it names no model.')}
              />
              <Dropdown
                label={t(PLATFORM_TITLE[platform])}
                value={status.defaults[platform] ?? ''}
                disabled={readOnly}
                options={[...status.models[platform]]
                  .sort((a, b) => Number(b.kind === 'phone') - Number(a.kind === 'phone'))
                  .map((model) => ({ value: model.name, label: model.name }))}
                onChange={(model) =>
                  call(
                    invokeOn(hostId, 'testDevices.setPreferences', {
                      [platform === 'ios' ? 'iosModel' : 'androidModel']: model,
                    }),
                  )
                }
              />
            </SettingsRow>
          ))}
        </section>
      )}
      {status?.installed && (
        <Collapsible className="mt-3">
          <CollapsibleTrigger
            render={<Button variant="ghost" size="sm" className="group/options text-caption text-muted-foreground" />}
          >
            {t('Advanced')}
            <ChevronDown size={14} className="transition-transform group-data-[panel-open]/options:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <SettingsRow className="settings-toggle">
              <SettingsLabel
                title={t('Keep a spare device ready')}
                help={t(
                  'The next thread gets its device in about half the time, but a spare simulator or emulator stays booted and holds memory.',
                )}
              />
              <Switch
                checked={status.keepWarm}
                disabled={readOnly}
                aria-label={t('Keep a spare device ready')}
                onCheckedChange={(checked) =>
                  call(invokeOn(hostId, 'testDevices.setPreferences', { keepWarm: checked }))
                }
              />
            </SettingsRow>
            <SettingsRow>
              <SettingsLabel
                title={t('Devices at once')}
                help={t('Automatic follows this host’s memory; threads past the limit wait in line.')}
              />
              <Dropdown
                label={t('Devices at once')}
                value={status.maxRunning === null ? 'auto' : String(status.maxRunning)}
                disabled={readOnly}
                options={[
                  { value: 'auto', label: t('Automatic') },
                  ...[1, 2, 3, 4, 5, 6].map((count) => ({ value: String(count), label: String(count) })),
                ]}
                onChange={(value) =>
                  call(
                    invokeOn(hostId, 'testDevices.setPreferences', {
                      maxRunning: value === 'auto' ? null : Number(value),
                    }),
                  )
                }
              />
            </SettingsRow>
            {!status.ios.unsupported && (
              <SettingsRow className="settings-toggle">
                <SettingsLabel
                  title={t('Slim iOS Simulators')}
                  help={t('Quicker to start and lighter on memory, without some system apps such as Safari.')}
                />
                <Switch
                  checked={status.slim}
                  disabled={readOnly}
                  aria-label={t('Slim iOS Simulators')}
                  onCheckedChange={(checked) => call(invokeOn(hostId, 'testDevices.setPreferences', { slim: checked }))}
                />
              </SettingsRow>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

/** Settings → Test devices for the selected host; devices belong to the computer that runs them. */
export function TestDevicesPage({ onLeave }: { onLeave?: () => void }) {
  useLanguage()
  const scope = useContext(SettingsScopeContext)
  const hostId = scope?.primaryId ?? ownHostId()
  return (
    <TestDeviceSettings
      key={`devices:${hostId}`}
      hostId={hostId}
      readOnly={!!scope?.targets.find((target) => target.id === hostId)?.viewOnly}
      onLeave={onLeave}
    />
  )
}
