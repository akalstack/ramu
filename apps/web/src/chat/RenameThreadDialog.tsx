import { useEffect, useRef, useState } from 'react'
import { byNoun, threadNoun } from '@ramu/shared/chat/threadNoun'
import { titleSourceNote } from '@ramu/shared/chat/threadStatus'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Sparkles } from '@/icons'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'

/**
 * Renames a chat or a thread from its menu. Suggest a name asks the host for a title from the conversation, which names
 * it at once and fills the field, so the person can keep it, edit it or type their own.
 */
export function RenameThreadDialog({
  task,
  online,
  onSave,
  onSuggest,
  onClose,
}: {
  task: Pick<Task, 'title' | 'titleSource' | 'titleGenerationState' | 'projectId' | 'channel'>
  online: boolean
  onSave: (title: string) => Promise<unknown>
  /** Absent where this window's model settings do not reach the thread's host. */
  onSuggest?: () => Promise<string>
  onClose: () => void
}) {
  useLanguage()
  const [title, setTitle] = useState(task.title)
  const [suggesting, setSuggesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const trimmed = title.trim()
  const noun = threadNoun(task)
  const pending = suggesting || task.titleGenerationState === 'pending'
  const save = () => {
    if (!online || !trimmed || pending) return
    onClose()
    if (trimmed !== task.title) void onSave(trimmed)
  }
  const suggest = async () => {
    if (!onSuggest || pending) return
    setSuggesting(true)
    setError(null)
    try {
      const named = await onSuggest()
      if (live.current) setTitle(named)
    } catch (reason) {
      if (live.current) setError(t(errorText(reason)))
    } finally {
      if (live.current) setSuggesting(false)
    }
  }
  const note = titleSourceNote(task.titleSource)
  return (
    <Dialog
      title={t('Rename')}
      confirmLabel={t('Save')}
      confirmDisabled={!online || !trimmed || pending}
      error={error}
      onConfirm={save}
      onCancel={onClose}
      footerLeading={
        onSuggest && (
          <Button
            variant="ghost"
            className="mr-auto whitespace-nowrap"
            disabled={!online || pending}
            onClick={() => void suggest()}
          >
            <Sparkles size={14} />{' '}
            {pending ? byNoun(noun, t('Naming project'), t('Naming thread')) : t('Suggest a name')}
          </Button>
        )
      }
    >
      <Input
        autoFocus
        aria-label={byNoun(noun, t('Project title'), t('Thread title'))}
        value={title}
        maxLength={200}
        disabled={pending}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            save()
          }
        }}
      />
      {note && <p className="text-caption text-muted-foreground">{t(note)}</p>}
      {!online && (
        <p role="status">
          {byNoun(
            noun,
            t('Connect to this host to rename the project.'),
            t('Connect to this host to rename the thread.'),
          )}
        </p>
      )}
    </Dialog>
  )
}
