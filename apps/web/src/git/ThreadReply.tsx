import { useState, type ReactNode } from 'react'
import { CornerDownRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/desktop-input'
import { t, useLanguage } from '../i18n'
import { changeKept, useKeptState } from '../lib/folds'

/**
 * Answering a review thread where it is read: Reply opens a box under its last comment, where the reply can also
 * resolve the thread, so a review is answered without leaving the pull request. Resolve on its own sits in the
 * thread's header.
 */
export function ThreadReply({
  threadId,
  resolved,
  resolvable,
  onReply,
  onStatus,
  aside,
}: {
  threadId: string
  resolved: boolean
  resolvable: boolean
  /** Posts the reply, which shows under the thread at once; resolves false when it failed. */
  onReply: (body: string) => Promise<boolean>
  onStatus?: (resolve: boolean) => Promise<boolean>
  /** Beside Reply while the box is closed, such as a note that Ramu drafted a reply. */
  aside?: ReactNode
}) {
  useLanguage()
  const bodyKey = `thread-reply:${threadId}`
  const [body, setBody] = useKeptState(bodyKey, '')
  const [open, setOpen] = useState(!!body.trim())
  const [busy, setBusy] = useState(false)
  const send = async (andResolve: boolean) => {
    const text = body.trim()
    setBusy(true)
    setBody('')
    setOpen(false)
    if (!(await onReply(text))) {
      // The words come back, before anything typed since; also when the pull request was left meanwhile.
      const restore = (now: string) => (now.trim() ? `${text}\n\n${now}` : text)
      changeKept(bodyKey, '', restore)
      setBody(restore)
      setOpen(true)
    } else if (andResolve && onStatus) await onStatus(true)
    setBusy(false)
  }
  if (!open)
    return (
      <div className="flex min-w-0 items-center gap-1">
        <Button variant="ghost" size="sm" className="flex-none" onClick={() => setOpen(true)}>
          <CornerDownRight size={13} />
          {t('Reply')}
        </Button>
        {aside}
      </div>
    )
  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        autoFocus
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && body.trim() && !busy) void send(false)
          if (event.key === 'Escape' && !body.trim()) setOpen(false)
        }}
        aria-label={t('Reply to this thread')}
        placeholder={t('Reply. Markdown works.')}
        className="min-h-16!"
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          {t('Cancel')}
        </Button>
        {resolvable && onStatus && !resolved && (
          <Button variant="secondary" disabled={busy || !body.trim()} onClick={() => void send(true)}>
            {t('Reply and resolve')}
          </Button>
        )}
        <Button disabled={busy || !body.trim()} onClick={() => void send(false)}>
          {t('Reply')}
        </Button>
      </div>
    </div>
  )
}
