import { useState } from 'react'
import { Checkbox } from '@/components/desktop-checkbox'
import { t as translate, useLanguage } from '../../../i18n'
import { Dialog } from '../../../Menu'

/** Confirms starting a new chat from this one's transcript. It cannot be dismissed while the new chat is being created. */
export function ContinueChatDialog({
  busy,
  chat = false,
  canUseWorktree,
  onCancel,
  onConfirm,
}: {
  busy: boolean
  /** It continues one of the person's chats, into a new chat. */
  chat?: boolean
  /** The thread is on the project's own checkout, so the new one may take a worktree and the uncommitted changes. */
  canUseWorktree: boolean
  onCancel: () => void
  onConfirm: (worktree: boolean) => void
}) {
  useLanguage()
  const [worktree, setWorktree] = useState(false)
  return (
    <Dialog
      title={chat ? translate('Continue in a new project?') : translate('Continue in a new thread?')}
      confirmLabel={chat ? translate('Continue in new project') : translate('Continue in new thread')}
      busy={busy}
      onCancel={() => {
        if (!busy) onCancel()
      }}
      onConfirm={() => onConfirm(worktree)}
    >
      <p>
        {chat
          ? translate('Start a new project with a summary of this one, so you can carry on with a fresh conversation.')
          : worktree
            ? translate(
                'Start a new thread on a new branch in its own worktree. It gets this conversation and a copy of the uncommitted changes, new files included. This checkout keeps its changes.',
              )
            : translate('Start a new thread in this checkout using the current conversation as context.')}
      </p>
      {canUseWorktree && (
        <label className="mt-2 flex items-center gap-2">
          <Checkbox checked={worktree} disabled={busy} onCheckedChange={(checked) => setWorktree(checked === true)} />
          {translate('In a new worktree, with the uncommitted changes')}
        </label>
      )}
    </Dialog>
  )
}
