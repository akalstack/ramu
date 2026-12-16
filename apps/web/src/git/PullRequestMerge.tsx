import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GitMerge } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ChipMenu } from '@/components/chip-menu'
import type { ForgeService, MergeMethod } from '@ramu/shared/types'
import type { PullRequestMergeOffer } from '@ramu/shared/pullRequests'
import { supportsPullRequest } from '@ramu/shared/pullRequestSupport'
import { ForgeProblemNote } from './ForgeProblemNote'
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
 * its branch goes, whether the service merges it once checks pass, and whether its thread is marked done. The Merge
 * block and the readiness list's Merge step both act through it.
 */
export function useMergeForm({
  taskId,
  repoId,
  url,
  service,
  offer,
  holds,
  threadTaskId,
  enabled,
  onMerged,
}: {
  taskId: string
  repoId: string
  url: string
  /** Absent where the caller does not know it, so only a host that holds merges offers merging later. */
  service?: ForgeService
  /** The service will not take a merge yet when `when-ready`, so the form starts on leaving it to merge on its own. */
  offer: PullRequestMergeOffer
  /** The host holds a merge itself where the service will not. */
  holds: boolean
  threadTaskId: string | null
  enabled: boolean
  onMerged: () => void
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
  const blockers = options.data?.blockers ?? []
  // A merge queue picks the method, merges in its turn and takes a pull request whose checks have not finished.
  const queue = !!options.data?.queue
  const autoMerge = (holds || (!!service && supportsPullRequest(service, 'auto-merge'))) && !queue
  const whenChecksPass = autoMerge && (checksPass ?? offer === 'when-ready')
  const later = whenChecksPass || queue
  const ready = (!!chosen || queue) && (!blockers.length || later) && options.isSuccess && !busy

  const merge = async () => {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      await host.invoke('forge.pullRequestAction', taskId, repoId, url, {
        kind: whenChecksPass && !queue ? 'auto-merge' : 'merge',
        method: chosen ?? 'merge',
        deleteBranch: deleteBranch && !!options.data?.canDeleteBranch,
      })
      try {
        if (chosen) localStorage.setItem(LAST_METHOD + repoId, chosen)
      } catch {
        // Remembering the method is a convenience.
      }
      // An automatic merge happens later, so its thread stays open until it does.
      if (markDone && threadTaskId && !later)
        // The merge itself went through; only the thread stayed open, which the person is told.
        await finishThreads(host.invoke, [threadTaskId]).catch((reason) =>
          notifyError(errorText(reason), t('Mark done')),
        )
      onMerged()
    } catch (e) {
      setError(t(errorText(e)))
    } finally {
      setBusy(false)
    }
  }

  return {
    options,
    methods,
    chosen,
    setMethod,
    blockers,
    queue,
    autoMerge,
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

/**
 * The Merge block under a pull request's review threads: the method as a chip, the choices as checkboxes
 * and the merge button, so merging needs no dialog. What blocks it is said above the choices.
 */
export function MergeBlock({
  form,
  draft,
  bare = false,
}: {
  form: MergeForm
  draft: boolean
  /** Inside a dialog that has its own title and Merge button. */
  bare?: boolean
}) {
  useLanguage()
  const check = (checked: boolean, onChange: (next: boolean) => void, label: string) => (
    <label className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
      <Checkbox checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      {label}
    </label>
  )
  return (
    <section aria-label={t('Merge')} className="flex flex-col gap-2">
      {!bare && <h3 className="m-0 flex h-6 items-center text-caption font-semibold text-(--text-3)">{t('Merge')}</h3>}
      {!!form.blockers.length && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-caption text-need">
          {form.blockers.map((blocker) => (
            <li key={blocker}>{t(blocker)}</li>
          ))}
        </ul>
      )}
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-(--radius-m) bg-card px-3 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
        {form.options.data?.canDeleteBranch && check(form.deleteBranch, form.setDeleteBranch, t('Delete branch'))}
        {form.autoMerge && check(form.whenChecksPass, form.setChecksPass, t('Merge once checks pass'))}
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
          {!bare && (
            <Button
              variant="outline"
              size="sm"
              disabled={draft || !form.ready}
              title={
                draft
                  ? t('Mark it ready for review before merging')
                  : form.whenChecksPass
                    ? t('It cannot merge yet. The hosting service merges it once it can.')
                    : undefined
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
