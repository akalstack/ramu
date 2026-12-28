import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  activeStackLayer,
  pullRequestStack,
  stackMergeable,
  stackNeedsRebase,
  stackOperationText,
  stackRebaseText,
  stackStepText,
} from '@ramu/shared/pullRequestStacks'
import { pullRequestRef } from '@ramu/shared/pullRequests'
import type { AgentSettings, ForgeService, PullRequestStackLayer, PullRequestSummary } from '@ramu/shared/types'
import { CircleCheck, CircleX, GitMerge, Layers, LoaderCircle, RefreshCw, TriangleAlert } from '@/icons'
import { Button } from '@/components/desktop-button'
import { cn } from 'cn'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useWorkspace } from '../workspace/workspace'
import { useHost } from '../workspace/HostProvider'
import { queryInvokerFor } from './hostQuery'
import { PullRequestIcon } from './PullRequestIcon'

/** A layer's checks as one mark beside it; nothing when it has none. */
function ChecksMark({ checks }: { checks: PullRequestSummary['checks'] }) {
  if (checks === 'success')
    return <CircleCheck size={12} className="flex-none text-ok" aria-label={t('Checks passed')} />
  if (checks === 'failure') return <CircleX size={12} className="flex-none text-bad" aria-label={t('Checks failed')} />
  if (checks === 'pending')
    return <span className="size-2 flex-none rounded-full bg-(--run)" aria-label={t('Checks running')} />
  return null
}

const stateWord = (layer: PullRequestStackLayer) =>
  layer.state === 'merged' ? t('Merged') : layer.state === 'closed' ? t('Closed') : layer.draft ? t('Draft') : null

/**
 * The stack a pull request belongs to, bottom layer last as the services draw it, so the layer it builds on sits
 * under it: each layer's number, title, state and checks, a click away. Shown at once from the list already read, and
 * completed by the host with the layers a rebase would move and the steps of a rebase or merge running on it, each
 * shown in its layer's row.
 */
export function PullRequestStackStrip({
  taskId,
  repoId,
  url,
  rows,
  service,
  canWrite,
  settings,
  onOpen,
}: {
  taskId: string
  repoId: string
  url: string
  /** The repository's pull requests as the page already read them, merged and closed ones included where known. */
  rows: readonly PullRequestSummary[]
  service: ForgeService
  /** The pull request can be changed from here: its repository is a project's, not one read through the service. */
  canWrite: boolean
  settings: AgentSettings
  onOpen: (layer: PullRequestStackLayer) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const known = pullRequestStack(rows, url)
  const read = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestStack', taskId, repoId, url),
    queryFn: () => call('forge.pullRequestStack', taskId, repoId, url),
    // Only a pull request the list already shows in a stack asks the host; the rest cost nothing.
    enabled: !!known,
    staleTime: 15_000,
    refetchInterval: (query) =>
      query.state.data?.operation?.state === 'running' ? 2_000 : document.hasFocus() ? 60_000 : false,
  })
  const [busy, setBusy] = useState<'rebase' | 'merge' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<{ text: string; warn: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const stack = read.data?.stack ?? known
  if (!stack) return null
  const operation = read.data?.operation ?? null
  const running = operation?.state === 'running'
  const active = activeStackLayer(operation)
  const stale = read.data?.stale ?? []
  const steps = new Map(operation?.layers.map((layer) => [layer.number, layer.step]))
  const ended = operation ? stackOperationText(operation) : null
  const openCount = stack.layers.filter((layer) => layer.state === 'open').length

  const rebase = async () => {
    setBusy('rebase')
    setError(null)
    setNotice(null)
    // The host records each layer's step as it goes; reading it meanwhile shows them.
    const watch = setInterval(() => void read.refetch({ cancelRefetch: false }), 1_000)
    try {
      const projectId = ws.projectOf(taskId)?.id
      if (!projectId) throw new Error(t('This checkout is not part of a repository in Ramu.'))
      const outcome = await host.invoke('thread.beginStackRebase', taskId, repoId, url, projectId, settings)
      const [text, values] = stackRebaseText(outcome)
      setNotice({ text: t(text, values), warn: outcome.kind !== 'rebased' })
      if (outcome.kind === 'conflicts' && outcome.taskId) {
        void ws.refresh().catch(() => {})
        ws.openTask(outcome.taskId)
      }
      window.dispatchEvent(new Event('ramu:git-updated'))
    } catch (e) {
      setError(errorText(e))
    } finally {
      clearInterval(watch)
      setBusy(null)
      void read.refetch()
    }
  }
  const merge = async () => {
    setBusy('merge')
    setError(null)
    setNotice(null)
    try {
      await host.invoke('forge.mergeStack', taskId, repoId, url, null)
      setConfirming(false)
      await read.refetch()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section
      aria-label={t('Stack')}
      className="flex flex-col gap-1.5 rounded-(--radius-m) px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]"
    >
      <div className="flex min-w-0 items-center gap-1.5 text-caption">
        <Layers size={13} className="flex-none text-(--text-3)" aria-hidden="true" />
        <span className="font-medium">
          {t('Stack · {0} of {1}', { '0': stack.current + 1, '1': stack.layers.length })}
        </span>
        <span className="flex-1" />
        {canWrite && (stackNeedsRebase(stack, stale) || busy === 'rebase') && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!!busy || running}
            aria-busy={busy === 'rebase'}
            title={t('Rebases each layer onto the one below and force-pushes it')}
            onClick={() => void rebase()}
          >
            <RefreshCw size={13} className={cn(busy === 'rebase' && 'animate-spin motion-reduce:animate-none')} />
            {busy === 'rebase' ? t('Rebasing…') : t('Rebase stack')}
          </Button>
        )}
        {canWrite && stackMergeable(stack) && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!!busy || running}
            aria-busy={running && operation?.kind === 'merge'}
            title={t('Merges the layers bottom-up, each once its checks pass')}
            onClick={() => setConfirming(true)}
          >
            {running && operation?.kind === 'merge' ? (
              <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" />
            ) : (
              <GitMerge size={13} />
            )}
            {running && operation?.kind === 'merge' ? t('Merging…') : t('Merge stack')}
          </Button>
        )}
      </div>
      {/* Top layer first, as the services draw a stack: each layer sits on the one under it. */}
      <ol className="m-0 flex list-none flex-col-reverse gap-px p-0">
        {stack.layers.map((layer, index) => {
          const step = steps.get(layer.number)
          const stepText = step ? stackStepText(step, operation!.kind) : null
          const current = index === stack.current
          return (
            <li key={layer.url}>
              <Button
                variant="tree"
                aria-current={current ? 'page' : undefined}
                onClick={() => !current && onOpen(layer)}
                className={cn(
                  'h-7 w-full min-w-0 justify-start gap-2 px-1.5 text-left text-caption',
                  current && 'bg-fill-hover font-medium',
                )}
              >
                <span className="w-4 flex-none text-right text-(--text-3) tabular-nums">{index + 1}</span>
                <PullRequestIcon pr={layer} size={13} />
                <span className="flex-none text-(--text-3) tabular-nums">{pullRequestRef(service, layer.number)}</span>
                <span className="min-w-0 flex-1 truncate">{layer.title}</span>
                {stale.includes(layer.number) && !step && (
                  <span className="flex-none text-warn">{t('Needs rebase')}</span>
                )}
                {active === layer.number && (
                  <LoaderCircle size={12} className="flex-none animate-spin motion-reduce:animate-none" />
                )}
                {stepText ? (
                  <span
                    className={cn(
                      'flex-none',
                      step === 'failed' || step === 'conflicts' ? 'text-bad' : 'text-(--text-3)',
                    )}
                  >
                    {t(stepText)}
                  </span>
                ) : (
                  <span className="flex-none text-(--text-3)">{stateWord(layer)}</span>
                )}
                <ChecksMark checks={layer.checks} />
              </Button>
            </li>
          )
        })}
      </ol>
      {stack.missing && (
        <p className="m-0 flex items-center gap-1.5 text-caption text-(--text-3)">
          <TriangleAlert size={12} className="flex-none text-warn" aria-hidden="true" />
          {t('The bottom layer targets {0}, which has no open pull request.', { '0': stack.missing })}
        </p>
      )}
      {stack.branchesAbove > 0 && (
        <p className="m-0 text-caption text-(--text-3)">
          {t('{0} pull requests build on the top layer; open one to see its line.', { '0': stack.branchesAbove })}
        </p>
      )}
      {(notice || ended || error) && (
        <p
          role="status"
          className={cn(
            'm-0 text-caption',
            error || notice?.warn || operation?.state === 'failed' ? 'text-bad' : 'text-(--text-3)',
          )}
        >
          {error ?? notice?.text ?? (ended ? t(ended[0], ended[1]) : null)}
          {!error && !notice && operation?.taskId && (
            <>
              {' '}
              <Button variant="link" size="sm" onClick={() => ws.openTask(operation.taskId!)}>
                {t('Open thread')}
              </Button>
            </>
          )}
        </p>
      )}
      {confirming && (
        <Dialog
          title={t('Merge {0} pull requests?', { '0': openCount })}
          confirmLabel={t('Merge stack')}
          busy={busy === 'merge'}
          error={error}
          onConfirm={() => void merge()}
          onCancel={() => setConfirming(false)}
        >
          <p className="m-0">
            {t(
              'Each layer merges in turn, bottom first. After a merge the next layer is retargeted to {0} and waits for its checks, then merges. It stops at the first one that fails.',
              { '0': stack.layers.find((layer) => layer.state === 'open')?.baseBranch ?? '' },
            )}
          </p>
        </Dialog>
      )}
    </section>
  )
}
