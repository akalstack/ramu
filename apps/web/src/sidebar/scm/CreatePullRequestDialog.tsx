import { LoadingDots } from '@/components/loading-dots'
import { Input, Textarea } from '@/components/desktop-input'
import { DIALOG_FIELDS } from '@/components/dialog-fields'
import { useEffect, useState } from 'react'
import { creationFor, dialogInput } from '@ramu/shared/pullRequestCreation'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import { Checkbox } from '@/components/desktop-checkbox'
import type { PullRequestInput } from '@ramu/shared/types'
import { Dialog } from '../../Menu'
import { t, useLanguage } from '../../i18n'
import { errorText } from '../../workspace/TaskPane'
import { useHost } from '../../workspace/HostProvider'
import { NewPullRequestPicks } from '../../git/PullRequestPickers'
import { notifyError } from '../../chat/Notifications'
import { followCreation } from '../../git/pullRequestCreations'
import { openCreatePullRequest } from '../../git/CreatePullRequestHost'
import { useHostRuntime } from '../../workspace/workspace'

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
  const { id: hostId, invoke } = useHost()
  const { on } = useHostRuntime()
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
    // What a failed try was asked with comes back, from this window or any other, so nothing typed is lost.
    const kept = invoke('forge.pullRequestCreations').then(
      (creations) => {
        const found = creationFor(creations, taskId, repoId)
        return found?.state === 'failed' ? found.input : undefined
      },
      () => undefined,
    )
    const restore = (input: PullRequestInput, typed: PullRequestInput | undefined) => {
      setInput(input)
      setPicks({
        reviewers: typed?.reviewers ?? [],
        assignees: typed?.assignees ?? [],
        labels: typed?.labels ?? [],
        milestone: typed?.milestone ?? null,
      })
    }
    void Promise.all([invoke('forge.pullRequestDraft', taskId, repoId), kept]).then(
      ([draft, typed]) => {
        if (!cancelled) restore(dialogInput(draft, typed), typed)
      },
      async (reason) => {
        const typed = await kept
        if (cancelled) return
        if (typed) restore(typed, typed)
        setError(errorText(reason))
      },
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [taskId, repoId] by design; the values it reads beyond these are current as of that run
  }, [taskId, repoId])

  // The host answers at once and goes on by itself, so the dialog closes and the person is free.
  const create = async () => {
    if (!input) return
    setBusy(true)
    setError(null)
    const request: PullRequestInput = {
      title: input.title,
      body: input.body,
      base: input.base,
      draft: input.draft,
      ...(input.branch !== undefined ? { branch: input.branch } : {}),
      ...(input.head ? { head: input.head } : {}),
      ...(input.from ? { from: input.from } : {}),
      ...(picks.reviewers.length ? { reviewers: picks.reviewers } : {}),
      ...(picks.assignees.length ? { assignees: picks.assignees } : {}),
      ...(picks.labels.length ? { labels: picks.labels } : {}),
      ...(picks.milestone ? { milestone: picks.milestone } : {}),
    }
    try {
      const creation = await invoke('forge.startPullRequest', taskId, repoId, request)
      followCreation(creation.id, hostId, on, () => void openCreatePullRequest(taskId, repoId))
      onDone(true)
    } catch (reason) {
      if (isUnknownMethodError(reason)) return createWhileOpen(request)
      setError(errorText(reason))
      setBusy(false)
    }
  }
  /** A host from before it could go on by itself: the dialog stays until the pull request is open. */
  const createWhileOpen = async (request: PullRequestInput) => {
    try {
      const status = await invoke('forge.createPullRequest', taskId, repoId, request)
      if (status.setupError) notifyError(t('The pull request is open, but: {0}', { '0': status.setupError }))
      window.dispatchEvent(new Event('ramu:git-updated'))
      onDone(true)
    } catch (reason) {
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={t('Create pull request')}
      confirmLabel={busy ? t('Creating…') : t('Create pull request')}
      confirmDisabled={
        !input?.title.trim() ||
        (input.branch !== undefined && (!input.branch.trim() || input.branch.trim() === input.base))
      }
      busy={busy}
      error={error}
      onCancel={() => onDone(false)}
      onConfirm={() => void create()}
    >
      {input ? (
        <fieldset disabled={busy} className={`${DIALOG_FIELDS} border-0 p-0`}>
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
