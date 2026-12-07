import { useState, type ReactNode } from 'react'
import { CornerDownRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/ui/textarea'
import { t, useLanguage } from '../i18n'

/**
 * Answering a review thread where it is read: Reply opens a box under its last comment, where the reply can also
 * resolve the thread, so a review is answered without leaving the pull request. Resolve on its own sits in the
 * thread's header.
 */
export function ThreadReply({
  resolved,
  resolvable,
  onReply,
  onStatus,
  aside,
}: {
  resolved: boolean
  resolvable: boolean
  /** Posts the reply; resolves false when it failed, keeping the text. */
  onReply: (body: string) => Promise<boolean>
  onStatus?: (resolve: boolean) => Promise<boolean>
  /** Beside Reply while the box is closed, such as a note that Ramu drafted a reply. */
  aside?: ReactNode
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState<'reply' | null>(null)
  const send = async (andResolve: boolean) => {
    setBusy('reply')
    const posted = await onReply(body.trim())
    if (posted && andResolve && onStatus) await onStatus(true)
    setBusy(null)
    if (posted) {
      setBody('')
      setOpen(false)
    }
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
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && body.trim()) void send(false)
          if (event.key === 'Escape' && !body.trim()) setOpen(false)
        }}
        aria-label={t('Reply to this thread')}
        placeholder={t('Reply. Markdown works.')}
        className="min-h-16 text-control"
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setOpen(false)}>
          {t('Cancel')}
        </Button>
        {resolvable && onStatus && !resolved && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy !== null || !body.trim()}
            onClick={() => void send(true)}
          >
            {t('Reply and resolve')}
          </Button>
        )}
        <Button size="sm" disabled={busy !== null || !body.trim()} onClick={() => void send(false)}>
          {busy === 'reply' ? t('Posting…') : t('Reply')}
        </Button>
      </div>
    </div>
  )
}
