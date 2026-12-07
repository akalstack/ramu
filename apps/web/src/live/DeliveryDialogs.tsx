import { useCallback, useEffect, useState } from 'react'
import { DELIVERY_STEP_LABELS } from '@ramu/shared/chat/threadLifecycle'
import { ordinal } from '@ramu/shared/i18n'
import { deliveryChoices, type DeliveryChoice, type DeliveryPlace } from '@ramu/shared/ship'
import type { ShipProjectStatus } from '@ramu/shared/types/ship'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { invokerFor } from '../ipc'
import { errorText } from '../lib/errors'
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
 * How a project just added should deliver its threads' work, chosen once. Ramu's recommendation comes first and is
 * picked, with why; closing without confirming leaves the project shipping only when asked, as before.
 */
function DeliveryChoiceDialog({ host, projectId, onClose }: { host: string; projectId: string; onClose: () => void }) {
  useLanguage()
  const call = invokerFor(host)
  const [status, setStatus] = useState<ShipProjectStatus | null>(null)
  const [chosen, setChosen] = useState(0)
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
  const choices: DeliveryChoice[] = deliveryChoices(status, t)
  const confirm = async () => {
    const choice = choices[chosen]
    if (!choice) return
    setBusy(true)
    setError(null)
    try {
      await call('ship.setDelivery', projectId, { finishLine: choice.finishLine, options: choice.options })
      onClose()
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('How should finished work be delivered?')}
      confirmLabel={t('Confirm')}
      busy={busy}
      error={error}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" aria-label={t('Delivery')}>
        {choices.map((choice, index) => (
          <label key={choice.label} className="flex items-start gap-2">
            <input
              type="radio"
              name="delivery"
              className="mt-1"
              checked={chosen === index}
              onChange={() => setChosen(index)}
            />
            <span className="flex min-w-0 flex-col">
              <span className="text-control">{choice.label}</span>
              <span className="text-caption text-muted-foreground">{choice.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="m-0 mt-2 text-caption text-muted-foreground">
        {t('You can change this later from the project’s Delivery… menu.')}
      </p>
    </Dialog>
  )
}
