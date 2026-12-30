import { VIEW_ONLY_WRITE_NOTICE } from '../../../composer/viewerAccess'
import { useEffect, useState } from 'react'
import { LoadingIcon } from '@/components/loading-icon'
import { Paperclip, PenLine } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/dialog'
import { notify } from '@/components/app-toaster'
import type { Attachment, UndoPreview } from '@ramu/shared/types'
import { t, useLanguage } from '../../../i18n'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'
import { errorText } from '../../../workspace/TaskPane'
import type { MessageEdit } from '../types'

/**
 * Changing a sent message takes the thread back to just before it: the message and everything after it leave the
 * transcript, and its text and attachments go back into the message box to change and send. Files stay as they are
 * unless the person ticks the box that also undoes what the agent changed from that message on.
 */
export function EditFromHereDialog({
  edit,
  sessionId,
  live,
  offlineHost,
  onCancel,
  onRewound,
  readOnly = false,
}: {
  readOnly?: boolean
  edit: MessageEdit
  sessionId: string
  /** The agent is working: rewinding stops it first. */
  live: boolean
  offlineHost: string | undefined
  onCancel: () => void
  onRewound: (text: string, files: Attachment[]) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [plan, setPlan] = useState<UndoPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [undoFiles, setUndoFiles] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Which files a revert would restore, so the button can say so (or step aside when there are none).
  useEffect(() => {
    if (offlineHost || readOnly) return
    let cancelled = false
    void invoke('reviews.chatUndoPreview', sessionId, edit.seq).then(
      (preview) => !cancelled && setPlan(preview),
      () => !cancelled && setPlan(null),
    )
    return () => {
      cancelled = true
    }
  }, [sessionId, edit.seq, offlineHost, readOnly, invoke])
  const ready = plan?.files.filter((file) => file.status === 'ready') ?? []
  const skipped = (plan?.files.length ?? 0) - ready.length

  const rewind = async () => {
    if (readOnly || offlineHost || busy) return
    const revert = undoFiles && ready.length > 0
    setBusy(true)
    setError(null)
    try {
      if (revert) {
        if (Object.values(ws.dirty).some(Boolean))
          throw new Error(t('Save or close unsaved files before reverting files.'))
        if (plan && ready.length) {
          await invoke(
            'reviews.chatUndoApply',
            plan.token,
            ready.map((file) => file.fileId),
          )
          window.dispatchEvent(new Event('ramu:git-updated'))
        }
      }
      await invoke('agent.rewind', sessionId, edit.seq)
      if (revert && skipped > 0)
        notify.add({
          title: skipped === 1 ? t('1 file was left as it is') : t('{0} files were left as they are', { '0': skipped }),
          description: t('They changed again after the agent edited them. Review them in Changes.'),
          type: 'warning',
        })
      onRewound(edit.text, edit.files)
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent
        className="max-h-[calc(100vh-48px)] overflow-y-auto w-[min(480px,calc(100vw-48px))] sm:max-w-none gap-0 p-0"
        showCloseButton={false}
      >
        <DialogHeader className="gap-1.5 px-5 pt-5 pb-3">
          <DialogTitle className="flex items-center gap-2 text-heading font-semibold">
            <PenLine size={15} className="text-brand" />
            {t('Change this message?')}
          </DialogTitle>
          <DialogDescription className="text-control leading-[1.5] text-muted-foreground">
            {live
              ? t(
                  'The agent stops and the thread goes back to just before this message, which returns to the message box for you to change and send again.',
                )
              : t(
                  'The thread goes back to just before this message, which returns to the message box for you to change and send again.',
                )}
          </DialogDescription>
        </DialogHeader>
        <blockquote className="mx-5 mb-3 line-clamp-3 border-l-2 border-brand/60 pl-3 text-control leading-[1.5] whitespace-pre-wrap text-(--text)">
          {edit.text || t('(attachments only)')}
          {edit.files.length > 0 && (
            <span className="mt-1 flex items-center gap-1 text-caption text-muted-foreground">
              <Paperclip size={12} />
              {edit.files.length === 1 ? t('1 attachment') : t('{0} attachments', { '0': edit.files.length })}
            </span>
          )}
        </blockquote>
        {ready.length > 0 && (
          <label className="mx-5 mb-3 flex cursor-default items-start gap-2.5 rounded-(--radius-m) px-3 py-2.5 text-control [border:1px_solid_var(--line)] has-[:checked]:[border-color:var(--bad)]">
            <Checkbox
              className="mt-0.5"
              checked={undoFiles}
              disabled={readOnly || busy || !!offlineHost}
              onCheckedChange={(checked) => setUndoFiles(checked === true)}
            />
            <span className="flex flex-col gap-0.5">
              <span>
                {ready.length === 1
                  ? t('Also undo the agent’s change to 1 file')
                  : t('Also undo the agent’s changes to {0} files', { '0': ready.length })}
              </span>
              <span className="text-caption text-muted-foreground">
                {t('What the agent changed from this message on goes back to how it was.')}
              </span>
            </span>
          </label>
        )}
        {readOnly && (
          <p role="status" className="mx-5 mb-3 text-caption text-muted-foreground">
            {t(VIEW_ONLY_WRITE_NOTICE)}
          </p>
        )}
        {(error || offlineHost) && (
          <p role="alert" className="mx-5 mb-3 text-caption text-bad">
            {error ?? t('{0} is offline. Connect it to rewind.', { '0': offlineHost })}
          </p>
        )}
        <div className="flex items-center justify-end gap-2 px-5 pt-1 pb-5">
          <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button
            variant={undoFiles && ready.length > 0 ? 'destructive' : 'default'}
            size="sm"
            autoFocus
            disabled={readOnly || busy || !!offlineHost}
            onClick={() => void rewind()}
          >
            {busy && <LoadingIcon />}
            {t('Change message')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
