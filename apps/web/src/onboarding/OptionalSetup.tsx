import type { ReactNode } from 'react'
import { appControlHelp, runtimeHelp } from '@ramu/shared/computerStatus'
import { testDeviceSummary } from '@ramu/shared/testDevices'
import { Button } from '@/components/desktop-button'
import { Bell, Check, Monitor, Smartphone } from '@/icons'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { ComputerSetupButton, SETUP_STARTED, useComputerSetup } from '../settings/computerSetup'
import {
  SystemNotificationButton,
  systemNotificationHelp,
  useSystemNotifications,
} from '../settings/systemNotifications'
import { FixButton, useTestDevices } from '../settings/testDeviceSetup'
import { computerStep, testDeviceStep } from './optionalSteps'
import { Row } from './parts'

const ICON = 'flex-none text-(--text-3)'
const Ready = () => <Check size={16} className="text-ok" aria-label={t('Ready')} />

/**
 * What agents can use beyond the code, each row with its state on this host and the one button that goes on with it:
 * the same setup as Settings. Nothing is asked for, installed or started until its button is pressed, and a row this
 * host cannot use is left out. Notifications are this computer's own.
 */
export function OptionalSetup({ hostId }: { hostId: string }) {
  return (
    <>
      <NotificationsRow />
      <ComputerRow hostId={hostId} />
      <TestDevicesRow hostId={hostId} />
    </>
  )
}

function NotificationsRow() {
  const notifications = useSystemNotifications()
  if (!notifications.status) return null
  return (
    <Row
      title={
        <>
          <Bell size={14} className={ICON} />
          {t('Notifications')}
        </>
      }
      help={<span role="status">{t(systemNotificationHelp(notifications))}</span>}
    >
      {notifications.status.state === 'allowed' && <Ready />}
      <SystemNotificationButton notifications={notifications} />
    </Row>
  )
}

function ComputerRow({ hostId }: { hostId: string }) {
  const setup = useComputerSetup(hostId)
  const { status, error, setupStarted, oldUpdate } = setup
  const step = computerStep(status, !!error, oldUpdate)
  if (step === 'hidden') return null
  const help =
    error ||
    t(
      step === 'checking'
        ? 'Checking…'
        : step === 'unavailable'
          ? runtimeHelp(status)
          : step === 'ready'
            ? 'Agents can use apps on this computer.'
            : setupStarted
              ? SETUP_STARTED
              : status?.apps?.available
                ? appControlHelp(status)
                : 'Lets agents use apps on this Mac. Installs Open Computer Use, then macOS asks for Accessibility and Screen Recording.',
    )
  return (
    <Row
      title={
        <>
          <Monitor size={14} className={ICON} />
          {t('Computer use')}
        </>
      }
      help={<span role={error ? 'alert' : 'status'}>{help}</span>}
    >
      {step === 'ready' && <Ready />}
      {step === 'set-up' && <ComputerSetupButton hostId={hostId} setup={setup} />}
    </Row>
  )
}

function TestDevicesRow({ hostId }: { hostId: string }) {
  const { status, error, call, settingUp, setUp } = useTestDevices(hostId)
  const step = testDeviceStep(status, !!error)
  if (step.kind === 'hidden') return null
  const row = (help: ReactNode, action?: ReactNode) => (
    <Row
      title={
        <>
          <Smartphone size={14} className={ICON} />
          {t('Test devices')}
        </>
      }
      help={<span role={error ? 'alert' : 'status'}>{error || help}</span>}
    >
      {action}
    </Row>
  )
  if (step.kind === 'checking') return row(t('Checking…'))
  if (step.kind === 'install')
    return row(
      t(
        'Lets agents check your app on an iOS Simulator or Android emulator. Installs two small tools in Ramu’s own folder.',
      ),
      <Button size="sm" disabled={settingUp} onClick={() => setUp(true)}>
        {settingUp ? t('Setting up…') : t('Set up')}
      </Button>,
    )
  if (step.kind === 'turn-on')
    return row(
      t('Lets agents check your app on a simulator or emulator of their own.'),
      <Button size="sm" variant="secondary" onClick={() => call(invokeOn(hostId, 'testDevices.setEnabled', true))}>
        {t('Turn on')}
      </Button>,
    )
  if (step.kind === 'missing')
    return (
      <>
        {row(t(step.next.length > 1 ? 'Get the tools for either one, then come back.' : 'Get this, then come back.'))}
        {step.next.map(({ platform, item }) => (
          <Row
            key={platform}
            title={`${t(platform === 'ios' ? 'iOS Simulator' : 'Android emulator')} · ${t(item.name)}`}
            help={item.fix}
          >
            <FixButton item={item.item} />
          </Row>
        ))}
      </>
    )
  const ready = status && testDeviceSummary(status).parts[0]
  return row(ready ? t(ready.text, ready.values) : '', <Ready />)
}
