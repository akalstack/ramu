import { useState } from 'react'
import { Checkbox } from '@/components/desktop-checkbox'
import { t as translate, useLanguage } from '../../../i18n'
import { Dialog } from '../../../Menu'

/**
 * Confirms **Merge back**: the fork's latest reply goes to the thread it came from as one message. A fork in its own
 * worktree may also be delivered; otherwise it can be marked done. It cannot be dismissed while merging.
 */
export function MergeBackDialog({
  sourceTitle,
  ownCheckout,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  sourceTitle: string
  /** The fork works on its own branch, so its changes are not in the source thread's checkout yet. */
  ownCheckout: boolean
  busy: boolean
  error: string | null
  onCancel: () => void
  onConfirm: (choice: { deliver: boolean; done: boolean }) => void
}) {
  useLanguage()
  const [deliver, setDeliver] = useState(false)
  const [done, setDone] = useState(true)
  return (
    <Dialog
      title={translate('Merge back into {0}?', { 0: sourceTitle })}
      confirmLabel={translate('Merge back')}
      busy={busy}
      error={error}
      onCancel={() => {
        if (!busy) onCancel()
      }}
      onConfirm={() => onConfirm({ deliver: ownCheckout && deliver, done: !(ownCheckout && deliver) && done })}
    >
      <p>
        {translate(
          'Sends this fork’s latest reply to “{0}” as one message, with a link back here. Its agent reads it and continues from it.',
          { 0: sourceTitle },
        )}
      </p>
      {ownCheckout ? (
        <>
          <p className="mt-2 text-muted-foreground">
            {translate('This fork works on its own branch, so its changes are not in that thread’s checkout yet.')}
          </p>
          <label className="mt-2 flex items-center gap-2">
            <Checkbox checked={deliver} disabled={busy} onCheckedChange={(checked) => setDeliver(checked === true)} />
            {translate('Also deliver this fork’s branch')}
          </label>
        </>
      ) : (
        <p className="mt-2 text-muted-foreground">
          {translate('This fork works in the same checkout, so its file changes are already there.')}
        </p>
      )}
      {!(ownCheckout && deliver) && (
        <label className="mt-2 flex items-center gap-2">
          <Checkbox checked={done} disabled={busy} onCheckedChange={(checked) => setDone(checked === true)} />
          {translate('Mark this fork done')}
        </label>
      )}
    </Dialog>
  )
}
