import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GitMerge } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ChipMenu } from '@/components/chip-menu'
import type { ForgeService, MergeMethod, MissingReview, PullRequestSummary } from '@ramu/shared/types'
import type { PullRequestMergeOffer } from '@ramu/shared/pullRequests'
import { supportsPullRequest } from '@ramu/shared/pullRequestSupport'
import { mergeLaterChoice, mergesLater, missingReviewNote } from '@ramu/shared/mergeWait'
import { ForgeProblemNote } from './ForgeProblemNote'
import { MergeWithoutReview, useMergeWithoutReview } from './MergeWithoutReview'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { finishThreads } from '../chat/FinishThreadDialog'
import { notifyError } from '../chat/Notifications'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'

const METHOD_LABEL: Record<MergeMethod, string> = {
  squash: 'Squash and merge',
  merge: 'Create a merge commit',
  rebase: 'Rebase and merge',
}

const LAST_METHOD = 'ramu:merge-method:'

function storedMethod(repoId: string): MergeMethod | null {
  try {
    const value = localStorage.getItem(LAST_METHOD + repoId)
    return value === 'merge' || value === 'squash' || value === 'rebase' ? value : null
  } catch {
    return null
  }
}

/**
 * How a pull request merges, chosen in place: the method the repository allows (the last one used here first), whether
 * its branch goes, whether the service merges it once checks pass, and whether its thread is marked done. The
 * readiness panel and the report's merge dialog both act through it.
 */
export function useMergeForm({
  taskId,
  repoId,
  url,
  service,
  offer,
  checks,
  waitSaidAbove = false,
  holds,
  threadTaskId,
  enabled,
  onMerged,
  onFailed,
}: {
  taskId: string
  repoId: string
  url: string
  /** Absent where the caller does not know it, so only a host that holds merges offers merging later. */
  service?: ForgeService
  /** The service will not take a merge yet when `when-ready`, so the form starts on leaving it to merge on its own. */
  offer: PullRequestMergeOffer
  /** How its checks stand; absent where the caller does not know. */
  checks?: PullRequestSummary['checks']
  /** The page around the form already says who is waited for, so the form only offers what to do about it. */
  waitSaidAbove?: boolean
  /** The host holds a merge itself where the service will not. */
  holds: boolean
  threadTaskId: string | null
  enabled: boolean
  onMerged: () => void
  /** Also told why it failed, for a caller whose form may be gone by then. */
  onFailed?: (message: string) => void
}) {
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const options = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.mergeOptions', taskId, repoId, url),
    queryFn: () => call('forge.mergeOptions', taskId, repoId, url),
    enabled,
  })
  const [method, setMethod] = useState<MergeMethod | null>(() => storedMethod(repoId))
  const [deleteBranch, setDeleteBranch] = useState(true)
  const [markDone, setMarkDone] = useState(true)
  // Undefined follows the offer, which can change as checks finish; a click makes it the person's choice.
  const [checksPass, setChecksPass] = useState<boolean | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const methods = options.data?.methods ?? []
  const chosen = method && methods.includes(method) ? method : (methods[0] ?? null)
  const missing = options.data?.missingReview
  // With a review missing nothing else blocks it, and the review is said on its own line.
  const blockers = missing ? [] : (options.data?.blockers ?? [])
  const mergeNow = useMergeWithoutReview(taskId, repoId, url)
  // A merge queue picks the method, merges in its turn and takes a pull request whose checks have not finished.
  const queue = !!options.data?.queue
  const standing = { offer, checks, missing }
  const laterChoice =
    (holds || (!!service && supportsPullRequest(service, 'auto-merge'))) && !queue ? mergeLaterChoice(standing) : null
  // A dialog of its own keeps waiting first, beside its button for merging without the review.
  const whenChecksPass = !!laterChoice && (checksPass ?? (mergesLater(standing) || (!!missing && !waitSaidAbove)))
  const later = whenChecksPass || queue
  const ready = (!!chosen || queue) && ((!blockers.length && !missing) || later) && options.isSuccess && !busy

  const send = async (withoutReview: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const branchGoes = deleteBranch && !!options.data?.canDeleteBranch
      if (withoutReview && missing && chosen) await mergeNow(missing, chosen, branchGoes)
      else
        await host.invoke('forge.pullRequestAction', taskId, repoId, url, {
          kind: whenChecksPass && !queue ? 'auto-merge' : 'merge',
          method: chosen ?? 'merge',
          deleteBranch: branchGoes,
        })
      try {
        if (chosen) localStorage.setItem(LAST_METHOD + repoId, chosen)
      } catch {
        // Remembering the method is a convenience.
      }
      // An automatic merge happens later, so its thread stays open until it does.
      if (markDone && threadTaskId && (!later || withoutReview))
        // The merge itself went through; only the thread stayed open, which the person is told.
        await finishThreads(host.invoke, [threadTaskId]).catch((reason) =>
          notifyError(errorText(reason), t('Mark done')),
        )
      onMerged()
    } catch (e) {
      setError(t(errorText(e)))
      onFailed?.(t(errorText(e)))
      if (withoutReview) void options.refetch()
    } finally {
      setBusy(false)
    }
  }
  const merge = async () => {
    if (ready) await send(false)
  }

  return {
    options,
    methods,
    chosen,
    setMethod,
    blockers,
    missing,
    mergeWithoutReview: () => void send(true),
    queue,
    laterChoice,
    waitSaidAbove,
    deleteBranch,
    setDeleteBranch,
    markDone,
    setMarkDone,
    whenChecksPass,
    setChecksPass,
    later,
    ready,
    busy,
    error,
    merge,
    threadTaskId,
  }
}

export type MergeForm = ReturnType<typeof useMergeForm>

/** What the merge button says: the queue, merging later, or now. */
export function mergeLabel(form: MergeForm) {
  if (form.queue) return t('Add to merge queue')
  if (form.busy) return t('Merging…')
  return form.whenChecksPass ? t('Merge when ready') : t('Merge')
}

/** What the missing review holds, and merging without it where that is possible, or why it is not. */
function MissingReviewLine({ form, missing }: { form: MergeForm; missing: MissingReview }) {
  const { text, values } = missingReviewNote(missing)
  if (form.waitSaidAbove)
    return missing.refused ? (
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{t(missing.refused)}</p>
    ) : null
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
        {[t(text, values), missing.refused && t(missing.refused)].filter(Boolean).join(' ')}
      </p>
      <MergeWithoutReview
        missing={missing}
        size="xs"
        disabled={form.busy || !form.chosen}
        onMerge={form.mergeWithoutReview}
      />
    </div>
  )
}

/**
 * How the pull request merges: the choices as checkboxes, the method and the merge button on one line, so merging needs
 * no dialog. What blocks it is said above the choices. The readiness panel and the report's merge dialog both draw it.
 */
export function MergeBlock({
  form,
  button,
}: {
  form: MergeForm
  /** How strong its Merge button is; none inside a dialog that has its own. */
  button: 'default' | 'outline' | 'none'
}) {
  useLanguage()
  const check = (checked: boolean, onChange: (next: boolean) => void, label: string) => (
    <label className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
      <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      {label}
    </label>
  )
  // The one button: past a review nobody has to give, unless the person chose to wait for it.
  const skips = form.waitSaidAbove && !form.later && !form.missing?.refused ? form.missing : undefined
  return (
    <section aria-label={t('Merge')} className="flex flex-col gap-2">
      {!!form.blockers.length && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-caption text-need">
          {form.blockers.map((blocker) => (
            <li key={blocker}>{t(blocker)}</li>
          ))}
        </ul>
      )}
      {form.missing && <MissingReviewLine form={form} missing={form.missing} />}
      {form.options.data?.problems?.map((problem) => (
        <ForgeProblemNote
          key={`${problem.what}:${problem.kind}`}
          problem={problem}
          className=""
          onRetry={() => form.options.refetch()}
        />
      ))}
      {form.queue && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('This branch merges through a queue. The hosting service merges the pull request in its turn.')}
        </p>
      )}
      {/* The options on the left; how it merges sits beside the button that merges it, read as one choice. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {form.options.data?.canDeleteBranch && check(form.deleteBranch, form.setDeleteBranch, t('Delete branch'))}
        {form.laterChoice && check(form.whenChecksPass, form.setChecksPass, t(form.laterChoice))}
        {form.threadTaskId && !form.later && check(form.markDone, form.setMarkDone, t('Mark its thread done'))}
        <div className="ml-auto flex items-center gap-1.5">
          {form.methods.length > 0 && !form.queue && (
            <ChipMenu
              label={t('Merge method')}
              value={form.chosen ?? ''}
              options={form.methods.map((value) => ({ value, label: t(METHOD_LABEL[value]) }))}
              onChange={(value) => form.setMethod(value as MergeMethod)}
            />
          )}
          {button !== 'none' && skips && (
            <MergeWithoutReview
              missing={skips}
              disabled={form.busy || !form.chosen}
              onMerge={form.mergeWithoutReview}
            />
          )}
          {button !== 'none' && !skips && (
            <Button
              variant={button}
              disabled={!form.ready}
              title={
                form.whenChecksPass ? t('It cannot merge yet. The hosting service merges it once it can.') : undefined
              }
              onClick={() => void form.merge()}
            >
              <GitMerge size={13} />
              {mergeLabel(form)}
            </Button>
          )}
        </div>
      </div>
      {(form.error ?? (form.options.isError ? errorText(form.options.error) : null)) && (
        <p role="alert" className="m-0 text-caption text-bad">
          {form.error ?? errorText(form.options.error)}
        </p>
      )}
    </section>
  )
}
