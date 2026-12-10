import { ArrowDown, ArrowUp, Check, GitCompareArrows, Loader2 } from '@/icons'
import { useState } from 'react'
import { trackingMoves, type TrackingMove } from '@ramu/shared/gitTracking'
import type { GitBranchInfo, GitStatus, RepositoryBinding } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t } from '../../i18n'
import { BranchPicker } from '../../git/GitControls'
import { useWorkspace } from '../../workspace/workspace'
import { GIT_BRANCH_ROW, ICON_BUTTON } from './classes'

/** A one-line state that truncates in a narrow panel, so it carries its text as its tooltip. */
function Note({ text }: { text: string }) {
  return <span title={text}>{text}</span>
}

/**
 * Where the branch stands relative to its upstream. Incoming and outgoing commits are small buttons that pull or push
 * them; while one runs it spins and both wait.
 */
export function TrackingLine({
  status,
  busy,
  running,
  onPull,
  onPush,
}: {
  status: GitStatus
  busy: boolean
  /** The move this line started that is still running. */
  running: TrackingMove['kind'] | null
  onPull: () => void
  onPush: () => void
}) {
  const moves = trackingMoves(status)
  return (
    <div className="git-tracking [&_>_*]:flex-none [&_>_*_+_*::before]:[content:'·'] [&_>_*_+_*::before]:mr-1.5 [&_>_*_+_*::before]:text-muted-foreground [&_>_span:only-child]:overflow-hidden [&_>_span:only-child]:text-ellipsis [&_>_span:only-child]:flex-initial flex items-center gap-1.5 min-w-0 p-[0_6px_0_25px] min-h-[18px] text-muted-foreground text-caption leading-[18px] whitespace-nowrap overflow-hidden tabular-nums">
      {status.upstream ? (
        <>
          <span className="git-upstream flex-initial! min-w-0 overflow-hidden text-ellipsis" title={status.upstream}>
            {status.upstream}
          </span>
          {moves.length ? (
            <span className="git-moves inline-flex items-center gap-0.5">
              {moves.map((move) => {
                const label = t(move.label, { '0': move.count })
                const working = running === move.kind
                const Icon = working ? Loader2 : move.kind === 'pull' ? ArrowDown : ArrowUp
                return (
                  <Button
                    key={move.kind}
                    variant="ghost"
                    size="sm"
                    className="git-move tabular-nums"
                    aria-label={label}
                    aria-busy={working || undefined}
                    title={status.operation ? t('Finish the {0} in progress first', { '0': status.operation }) : label}
                    disabled={busy || !!running || !!status.operation}
                    onClick={move.kind === 'pull' ? onPull : onPush}
                  >
                    <Icon size={13} className={working ? 'animate-spin' : undefined} aria-hidden="true" />
                    {move.count}
                  </Button>
                )
              })}
            </span>
          ) : (
            <span className="git-synced [&_svg]:text-ok inline-flex items-center gap-[3px]">
              <Check size={11} />
              {t('Up to date')}
            </span>
          )}
        </>
      ) : status.detached ? (
        <Note text={t('Not on a branch. Switch to one to commit and sync.')} />
      ) : !status.oid ? (
        <Note text={t('No commits yet.')} />
      ) : !status.remote ? (
        <Note text={t('Local only. Add a remote to push.')} />
      ) : (
        <Note text={t('Not published yet. Sync to publish it.')} />
      )}
    </div>
  )
}

/** Branch picker, compare-with-upstream shortcut and tracking state with its pull and push buttons. */
export function BranchSection({
  taskId,
  binding,
  status,
  branches,
  busy,
  onCheckout,
  onPull,
  onPush,
}: {
  taskId: string
  binding: RepositoryBinding
  status: GitStatus | null
  branches: GitBranchInfo[]
  busy: boolean
  onCheckout: (branch: string) => void
  onPull: () => Promise<void>
  onPush: () => Promise<void>
}) {
  const ws = useWorkspace()
  const [running, setRunning] = useState<TrackingMove['kind'] | null>(null)
  const start = (kind: TrackingMove['kind'], action: () => Promise<void>) => {
    setRunning(kind)
    void action().finally(() => setRunning(null))
  }
  return (
    <div className="git-branch flex flex-col gap-0 p-[0_0_6px]">
      <div className={GIT_BRANCH_ROW}>
        <BranchPicker
          binding={binding}
          status={status}
          branches={branches}
          busy={busy}
          className="git-branch-btn"
          onChange={onCheckout}
        />
        {status?.upstream && (
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON}
            aria-label={t('Compare with {0}', { '0': status.upstream })}
            onClick={() =>
              ws.openView(taskId, {
                kind: 'git',
                repoId: binding.repoId,
                title: t('Compare with {0}', { '0': status.upstream }),
              })
            }
          >
            <GitCompareArrows size={13} />
          </Button>
        )}
      </div>
      {status && (
        <TrackingLine
          status={status}
          busy={busy}
          running={running}
          onPull={() => start('pull', onPull)}
          onPush={() => start('push', onPush)}
        />
      )}
    </div>
  )
}
