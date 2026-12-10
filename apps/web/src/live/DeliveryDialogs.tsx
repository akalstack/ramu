import { useCallback, useEffect, useState } from 'react'
import { DELIVERY_STEP_LABELS } from '@ramu/shared/chat/threadLifecycle'
import { ordinal } from '@ramu/shared/i18n'
import {
  SHIP_OPTION_LABEL,
  deliverySetup,
  finishLineHelp,
  reachableFinishLines,
  recommendedFinishLine,
  type DeliveryPlace,
  type FinishLine,
} from '@ramu/shared/ship'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { Switch } from '@/components/ui/switch'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { invokerFor } from '../ipc'
import { errorText } from '../lib/errors'
import { FinishLineField } from './FinishLineField'
import { ShipSection } from './ShipSection'

/** What a delivery dialog is open for: choosing once for a project just added, or the full settings. */
type DeliveryRequest = { kind: 'choose' | 'settings'; host: string; projectId: string; name?: string }
const listeners = new Set<(request: DeliveryRequest) => void>()
const show = (request: DeliveryRequest) => listeners.forEach((listener) => listener(request))

/** A project was just added by hand: ask once how its threads end, with Ramu's recommendation picked. */
export const askDelivery = (host: string, projectId: string) => show({ kind: 'choose', host, projectId })

/** Opens a project's delivery settings, as its menu, settings search and the command palette do. */
export const openDelivery = (host: string, projectId: string, name?: string) =>
  show({ kind: 'settings', host, projectId, ...(name ? { name } : {}) })

/** The thread's place in its repository's line to deliver, or the step under way, in the lifecycle chip's words. */
export const deliveryLabel = (place: DeliveryPlace) =>
  place.state === 'landing'
    ? t(place.step ? DELIVERY_STEP_LABELS[place.step] : 'Delivering')
    : t('In line to deliver · {2}', { 2: ordinal(place.position) })

/** Mounted once: shows whichever delivery dialog was asked for last. */
export function DeliveryDialogHost() {
  const [request, setRequest] = useState<DeliveryRequest | null>(null)
  const close = useCallback(() => setRequest(null), [])
  useEffect(() => {
    listeners.add(setRequest)
    return () => {
      listeners.delete(setRequest)
    }
  }, [])
  if (!request) return null
  return request.kind === 'choose' ? (
    <DeliveryChoiceDialog key={request.projectId} {...request} onClose={close} />
  ) : (
    <DeliverySettingsDialog key={request.projectId} {...request} onClose={close} />
  )
}

/** The full delivery settings of a project, from anywhere: they need the project's host on screen. */
function DeliverySettingsDialog({
  projectId,
  name,
  onClose,
}: {
  projectId: string
  name?: string
  onClose: () => void
}) {
  useLanguage()
  return (
    <Dialog
      title={name ? t('Delivery · {0}', { 0: name }) : t('Delivery')}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
    >
      <ShipSection projectId={projectId} />
    </Dialog>
  )
}

/**
 * How a project just added should deliver its threads' work, chosen once with the same Finish line field as its Delivery
 * settings. Ramu's recommendation comes picked and says why; closing without confirming leaves the project shipping
 * only when asked, as before.
 */
function DeliveryChoiceDialog({ host, projectId, onClose }: { host: string; projectId: string; onClose: () => void }) {
  useLanguage()
  const call = invokerFor(host)
  const [status, setStatus] = useState<ShipProjectStatus | null>(null)
  const [line, setLine] = useState<FinishLine | null>(null)
  const [autoShip, setAutoShip] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    call('ship.project', projectId).then(
      (value) => {
        if (!current) return
        // A project someone already chose for keeps its choice; nothing to ask.
        if (value.decided) onClose()
        else setStatus(value)
      },
      () => current && onClose(),
    )
    return () => {
      current = false
    }
  }, [call, projectId, onClose])
  if (!status) return null
  const recommended = recommendedFinishLine(status)
  const finishLine = line ?? recommended
  const options = deliverySetup(status, finishLine, autoShip)
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await call('ship.setDelivery', projectId, { finishLine, options })
      onClose()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  const autoShipLabel = t(SHIP_OPTION_LABEL.autoShip.title)
  return (
    <Dialog
      title={t('How should finished work be delivered?')}
      confirmLabel={t('Confirm')}
      busy={busy}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <div className="flex flex-col gap-3">
        <label className="flex items-start gap-3">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-control">{autoShipLabel}</span>
            <span className="text-caption text-muted-foreground">{t(SHIP_OPTION_LABEL.autoShip.help)}</span>
          </span>
          <Switch
            aria-label={autoShipLabel}
            checked={options.autoShip}
            disabled={busy || status.forbidden.includes('autoShip')}
            onCheckedChange={setAutoShip}
          />
        </label>
        <div className="h-px [background:var(--line)]" />
        <FinishLineField
          value={finishLine}
          marked={recommended}
          markLabel={t('Recommended')}
          allowed={reachableFinishLines(status)}
          description={[
            finishLineHelp(finishLine, options, t),
            ...(finishLine === status.recommended.finishLine ? [t(status.recommended.reason)] : []),
          ]}
          disabled={busy}
          onChange={setLine}
        />
        <p className="m-0 text-caption text-muted-foreground">
          {t('You can change this later from the project’s Delivery… menu.')}
        </p>
      </div>
    </Dialog>
  )
}
