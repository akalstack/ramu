import { LoadingDots } from '@/components/loading-dots'
import { useEffect, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { PullRequestInput } from '@ramu/shared/types'
import { Dialog } from '../../Menu'
import { t, useLanguage } from '../../i18n'
import { errorText } from '../../workspace/TaskPane'
import { useHost } from '../../workspace/HostProvider'
import { NewPullRequestPicks } from '../../git/PullRequestPickers'
import { notifyError } from '../../chat/Notifications'

const FIELDS =
  'grid gap-3 mt-1 [&_label]:flex [&_label]:flex-col [&_label]:gap-1.5 [&_label]:text-caption [&_textarea]:resize-y [&_textarea]:leading-[1.5]'

/**
 * Title and description drafted from the branch's commits (closing the issue its chat started from),
 * editable before anything is pushed. Confirming publishes the branch if needed and opens the pull request.
 */
export function CreatePullRequestDialog({
  taskId,
  repoId,
  onDone,
}: {
  taskId: string
  repoId: string
  onDone: (created: boolean) => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [input, setInput] = useState<PullRequestInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picks, setPicks] = useState<{
    reviewers: string[]
    assignees: string[]
    labels: string[]
    milestone: string | null
  }>({ reviewers: [], assignees: [], labels: [], milestone: null })

  useEffect(() => {
    let cancelled = false
    invoke('forge.pullRequestDraft', taskId, repoId).then(
      (draft) => {
        if (!cancelled)
          setInput({
            title: draft.title,
            body: draft.body,
            base: draft.base,
            draft: false,
            ...(draft.branch ? { branch: draft.branch } : {}),
          })
      },
      (reason) => {
        if (!cancelled) setError(errorText(reason))
      },
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [taskId, repoId] by design; the values it reads beyond these are current as of that run
  }, [taskId, repoId])

  const create = async () => {
    if (!input) return
    setBusy(true)
    setError(null)
    try {
      const status = await invoke('forge.createPullRequest', taskId, repoId, {
        ...input,
        ...(picks.reviewers.length ? { reviewers: picks.reviewers } : {}),
        ...(picks.assignees.length ? { assignees: picks.assignees } : {}),
        ...(picks.labels.length ? { labels: picks.labels } : {}),
        ...(picks.milestone ? { milestone: picks.milestone } : {}),
      })
      // The pull request is open either way; what the service refused is said, to be set again from its page.
      if (status.setupError) notifyError(t('The pull request is open, but: {0}', { '0': status.setupError }))
      window.dispatchEvent(new Event('ramu:git-updated'))
      onDone(true)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={t('Create pull request')}
      confirmLabel={busy ? t('Creating…') : t('Create pull request')}
      confirmDisabled={!input?.title.trim() || (input.branch !== undefined && !input.branch.trim())}
      busy={busy}
      error={error}
      onCancel={() => onDone(false)}
      onConfirm={() => void create()}
    >
      {input ? (
        <fieldset disabled={busy} className={`${FIELDS} border-0 p-0`}>
          <p className="muted text-muted-foreground small text-caption m-0">
            {input.branch !== undefined
              ? t('Into {0}. Your commits move to a new branch, which is published first. {0} itself is not changed.', {
                  '0': input.base,
                })
              : t('Into {0}. The branch is published first if it is not on the remote yet.', { '0': input.base })}
          </p>
          {input.branch !== undefined && (
            <label>
              {t('New branch')}
              <Input
                value={input.branch}
                maxLength={200}
                onChange={(event) => setInput({ ...input, branch: event.target.value })}
              />
            </label>
          )}
          <label>
            {t('Title')}
            <Input
              autoFocus
              value={input.title}
              maxLength={500}
              onChange={(event) => setInput({ ...input, title: event.target.value })}
            />
          </label>
          <label>
            {t('Description')}
            <Textarea
              rows={8}
              value={input.body}
              maxLength={100_000}
              onChange={(event) => setInput({ ...input, body: event.target.value })}
            />
          </label>
          <NewPullRequestPicks taskId={taskId} repoId={repoId} value={picks} onChange={setPicks} />
          <label className="flex-row! items-center">
            <Checkbox
              checked={input.draft}
              onCheckedChange={(checked) => setInput({ ...input, draft: checked === true })}
            />
            {t('Open as draft')}
          </label>
        </fieldset>
      ) : (
        !error && (
          <p className="muted m-0 flex items-center gap-2 text-muted-foreground" role="status">
            <LoadingDots />
            {t('Writing the title and description from your commits…')}
          </p>
        )
      )}
    </Dialog>
  )
}
