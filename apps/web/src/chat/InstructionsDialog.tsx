import { useEffect, useId, useState } from 'react'
import { CHAT_INSTRUCTIONS_MAX, type InstructionsView } from '@ramu/shared/chat/chatInstructions'
import { Textarea } from '@/components/desktop-input'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import type { InstructionsTarget } from './openInstructions'

/** Text typed and not yet saved, kept while the window is open so closing the dialog loses nothing. */
const drafts = new Map<string, string>()

export function InstructionsHost() {
  const [target, setTarget] = useState<InstructionsTarget | null>(null)
  useEffect(() => {
    const open = (event: Event) => setTarget((event as CustomEvent<InstructionsTarget>).detail)
    window.addEventListener('ramu:instructions', open)
    return () => window.removeEventListener('ramu:instructions', open)
  }, [])
  if (!target) return null
  return (
    <InstructionsDialog key={`${target.hostId}:${target.taskId}`} target={target} onClose={() => setTarget(null)} />
  )
}

function InstructionsDialog({ target, onClose }: { target: InstructionsTarget; onClose: () => void }) {
  const language = useLanguage()
  const { hostId, taskId, readOnly } = target
  const draftKey = `${hostId}:${taskId}`
  const [view, setView] = useState<InstructionsView | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const note = useId()

  useEffect(() => {
    let live = true
    void invokeOn(hostId, 'chats.instructions', taskId).then(
      (next) => {
        if (!live) return
        setView(next)
        setText(drafts.get(`${hostId}:${taskId}`) ?? next.text)
      },
      (reason) => live && setError(errorText(reason)),
    )
    return () => {
      live = false
    }
  }, [hostId, taskId])

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await invokeOn(hostId, 'chats.setInstructions', taskId, text)
      drafts.delete(draftKey)
      onClose()
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }
  const changed = view?.updatedAt
    ? new Date(view.updatedAt).toLocaleString(language === 'id' ? 'id-ID' : undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null

  return (
    <Dialog
      title={t('Project instructions')}
      confirmLabel={readOnly ? t('Close') : t('Save')}
      cancellable={!readOnly}
      confirmDisabled={!readOnly && (!view || text.trim() === view.text)}
      busy={busy}
      error={error}
      onConfirm={readOnly ? onClose : () => void save()}
      onCancel={onClose}
    >
      <p id={note} className="m-0">
        {readOnly && view?.from
          ? view.from.host
            ? t('This thread started with these from the project “{0}” on {1}.', {
                0: view.from.chat,
                1: view.from.host,
              })
            : t('This thread started with these from the project “{0}”.', { 0: view.from.chat })
          : t('Applies from the project’s next turn and to threads it starts from now on.')}
      </p>
      <Textarea
        aria-label={t('Project instructions')}
        aria-describedby={note}
        className="h-64 w-full resize-y leading-normal"
        value={text}
        readOnly={readOnly}
        disabled={!view}
        autoFocus
        maxLength={CHAT_INSTRUCTIONS_MAX}
        placeholder={view && !readOnly ? t('How this project and its threads should work') : undefined}
        onChange={(event) => {
          setText(event.target.value)
          drafts.set(draftKey, event.target.value)
        }}
      />
      {!readOnly && (changed || text.length > CHAT_INSTRUCTIONS_MAX * 0.9) && (
        <p className="m-0 text-caption text-muted-foreground">
          {changed
            ? view?.by === 'agent'
              ? t('Changed by Ramu · {0}', { 0: changed })
              : t('Changed by you · {0}', { 0: changed })
            : null}
          {text.length > CHAT_INSTRUCTIONS_MAX * 0.9 ? ` ${text.length} / ${CHAT_INSTRUCTIONS_MAX}` : null}
        </p>
      )}
    </Dialog>
  )
}
