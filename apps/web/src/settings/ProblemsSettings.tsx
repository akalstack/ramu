import { useCallback, useEffect, useState } from 'react'
import {
  PROBLEM_CATEGORY_LABEL,
  problemBrief,
  problemClearingText,
  type Problem,
  type ProblemClearing,
  type ProblemSummary,
} from '@ramu/shared/problems'
import { Bug, Copy, Trash2 } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { LoadingLine } from '@/components/loading-line'
import { Dialog, timeAgo } from '../Menu'
import { t, useLanguage } from '../i18n'
import { copyText } from '../ipc'
import { errorText } from '../lib/errors'
import { useLoadState } from '../lib/useLoadState'
import { notifyError } from '../chat/Notifications'
import { openReportProblem } from '../problems/reportProblem'
import { useSettingsEvents, type useSettingsInvoke } from './SettingsScope'
import { onHostChanges } from '../workspace/hostChanges'
import { GrowingRows } from '@/components/growing-rows'

type Invoke = ReturnType<typeof useSettingsInvoke>

const when = (at: number) => new Date(at).toLocaleString()

/**
 * Settings › About › Diagnostics › Problems: the host's problem log, newest first. Each entry opens with its diagnostics,
 * can be marked fixed with the commit that fixed it, and copies as a brief for an agent. Entries leave the log one by
 * one, all the fixed ones or all at once, each after a question.
 */
export function ProblemsSettings({
  invoke,
  hostName,
  viewOnly = false,
}: {
  invoke: Invoke
  /** The host whose log this is, named before entries are cleared from it. */
  hostName: string
  /** A view-only device changes nothing here; the host refuses it too. */
  viewOnly?: boolean
}) {
  useLanguage()
  const [problems, setProblems] = useState<ProblemSummary[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [clearing, setClearing] = useState<ProblemClearing | null>(null)
  const read = useCallback(() => {
    setLoading(true)
    void invoke('problems.list')
      .then(
        (list) => {
          setProblems(list)
          setFailed(false)
        },
        () => setFailed(true),
      )
      .finally(() => setLoading(false))
  }, [invoke])
  useEffect(read, [read])
  const on = useSettingsEvents()
  // Agents note and fix problems during their turns, so the log is read again as a turn ends.
  useEffect(() => {
    const offs = [
      on('agent:event', ({ event }) => {
        if (event.kind === 'state' && event.state === 'idle') read()
      }),
      onHostChanges(on, [], read),
    ]
    return () => offs.forEach((off) => off())
  }, [on, read])
  const { state, slow } = useLoadState({ hasData: problems !== null, loading, error: failed })
  const openCount = problems?.filter((entry) => entry.status === 'open').length ?? 0
  const fixedIds = problems?.filter((entry) => entry.status === 'fixed').map((entry) => entry.id) ?? []

  return (
    <div className="mb-4 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-control font-medium text-foreground">
          {t('Problems')}
          {openCount > 0 && (
            <span className="ml-1.5 text-caption text-muted-foreground">{t('{0} open', { 0: openCount })}</span>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          {!viewOnly && fixedIds.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setClearing({ what: 'fixed', ids: fixedIds })}>
              {t('Clear fixed')}
            </Button>
          )}
          {!viewOnly && !!problems?.length && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setClearing({ what: 'all', ids: problems.map((entry) => entry.id) })}
            >
              {t('Clear all')}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => openReportProblem()}>
            <Bug size={13} />
            {t('Report a problem…')}
          </Button>
        </div>
      </div>
      {state === 'first-load' ? (
        slow ? (
          <LoadingLine label={t('Loading problems…')} />
        ) : (
          <div className="h-9" />
        )
      ) : state === 'error' ? (
        <p className="m-0 text-caption text-muted-foreground">
          {t('Couldn’t read the problem log. This host may need an update.')}
        </p>
      ) : state === 'empty' || !problems?.length ? (
        <p className="m-0 text-caption text-muted-foreground">
          {t('Nothing reported yet. Report a problem whenever you work around Ramu; crashes are added by themselves.')}
        </p>
      ) : (
        <div className="flex max-h-72 flex-col overflow-y-auto rounded-(--radius-m) bg-fill p-1">
          <GrowingRows items={problems} itemKey={(entry) => entry.id}>
            {(entry) => (
              <Row
                lines={2}
                lead={
                  <StatusGlyph
                    status={entry.status === 'fixed' ? 'done' : entry.category === 'crash' ? 'failed' : 'needs-you'}
                    size={14}
                    label={null}
                  />
                }
                title={entry.note}
                reason={`${t(PROBLEM_CATEGORY_LABEL[entry.category])}${entry.count > 1 ? ` · ×${entry.count}` : ''}${
                  entry.status === 'fixed' ? ` · ${t('Fixed')}` : ''
                }`}
                meta={timeAgo(entry.lastAt)}
                tooltip={when(entry.lastAt)}
                action={
                  viewOnly ? undefined : (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t('Remove')}
                      title={t('Remove')}
                      onClick={() => setClearing({ what: 'one', ids: [entry.id] })}
                    >
                      <Trash2 />
                    </Button>
                  )
                }
                onClick={() => setOpen(entry.id)}
              />
            )}
          </GrowingRows>
        </div>
      )}
      {open && (
        <ProblemDialog
          id={open}
          invoke={invoke}
          onChanged={(changed) =>
            setProblems((list) => list?.map((entry) => (entry.id === changed.id ? changed : entry)) ?? list)
          }
          onClose={() => setOpen(null)}
          {...(viewOnly
            ? {}
            : {
                onRemove: () => {
                  setOpen(null)
                  setClearing({ what: 'one', ids: [open] })
                },
              })}
        />
      )}
      {clearing && (
        <ClearProblemsDialog
          clearing={clearing}
          hostName={hostName}
          invoke={invoke}
          onCleared={setProblems}
          onClose={() => setClearing(null)}
        />
      )}
    </div>
  )
}

function ClearProblemsDialog({
  clearing,
  hostName,
  invoke,
  onCleared,
  onClose,
}: {
  clearing: ProblemClearing
  hostName: string
  invoke: Invoke
  onCleared: (left: ProblemSummary[]) => void
  onClose: () => void
}) {
  useLanguage()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const text = problemClearingText(clearing, hostName, t)
  const clear = () => {
    setBusy(true)
    setError(null)
    void invoke('problems.remove', clearing.ids).then(
      (left) => {
        onCleared(left)
        onClose()
      },
      (reason) => {
        setError(errorText(reason))
        setBusy(false)
      },
    )
  }
  return (
    <Dialog
      title={text.title}
      confirmLabel={text.confirm}
      danger
      busy={busy}
      error={error}
      onConfirm={clear}
      onCancel={onClose}
    >
      <p className="m-0">{text.detail}</p>
    </Dialog>
  )
}

function ProblemDialog({
  id,
  invoke,
  onChanged,
  onRemove,
  onClose,
}: {
  id: string
  invoke: Invoke
  onChanged: (entry: ProblemSummary) => void
  onRemove?: () => void
  onClose: () => void
}) {
  useLanguage()
  const [problem, setProblem] = useState<Problem | null>(null)
  const [shot, setShot] = useState<string | null>(null)
  const [fixedIn, setFixedIn] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void invoke('problems.read', id).then(
      (read) => {
        setProblem(read)
        setFixedIn(read.fixedIn ?? '')
        if (read.screenshot)
          void invoke('problems.screenshot', id).then(
            (picture) => picture && setShot(`data:${picture.type};base64,${picture.data}`),
            () => {},
          )
      },
      (reason) => setError(errorText(reason)),
    )
  }, [id, invoke])
  const fixed = problem?.status === 'fixed'
  const setStatus = () => {
    setBusy(true)
    setError(null)
    void (fixed ? invoke('problems.setStatus', id, 'open') : invoke('problems.setStatus', id, 'fixed', fixedIn.trim()))
      .then((entry) => {
        onChanged(entry)
        onClose()
      })
      .catch((reason) => {
        setError(errorText(reason))
        setBusy(false)
      })
  }
  const diagnostics = problem ? JSON.stringify({ ...problem.diagnostics, log: undefined }, null, 2) : ''
  return (
    <Dialog
      title={problem ? t(PROBLEM_CATEGORY_LABEL[problem.category]) : t('Problem')}
      confirmLabel={fixed ? t('Reopen') : t('Mark fixed')}
      confirmDisabled={!problem}
      busy={busy}
      error={error}
      onConfirm={setStatus}
      onCancel={onClose}
      footerLeading={
        onRemove && (
          <Button size="sm" variant="ghost" className="hover:text-bad" disabled={busy} onClick={onRemove}>
            {t('Remove')}
          </Button>
        )
      }
      extraActions={
        <Button
          variant="outline"
          disabled={!problem}
          onClick={() =>
            problem && void copyText(problemBrief(problem)).catch((reason) => notifyError(errorText(reason)))
          }
        >
          <Copy size={13} />
          {t('Copy for an agent')}
        </Button>
      }
    >
      <div className="dialog-wide flex flex-col gap-2">
        {!problem ? (
          <LoadingLine label={t('Loading problem…')} />
        ) : (
          <>
            <p className="m-0 text-control text-foreground">{problem.note}</p>
            <p className="m-0 text-caption">
              {[
                when(problem.at),
                problem.count > 1
                  ? t('happened {0} times, last {1}', { 0: problem.count, 1: when(problem.lastAt) })
                  : '',
                problem.threadTitle ? t('thread “{0}”', { 0: problem.threadTitle }) : '',
                fixed ? (problem.fixedIn ? t('fixed in {0}', { 0: problem.fixedIn }) : t('fixed')) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {shot && (
              <img
                src={shot}
                alt={t('The window when it was reported')}
                className="max-h-56 w-fit rounded-(--radius-s) border border-border"
              />
            )}
            {!fixed && (
              <Input
                value={fixedIn}
                maxLength={500}
                aria-label={t('Fixed in (commit or link)')}
                placeholder={t('Fixed in (commit or link)')}
                onChange={(event) => setFixedIn(event.target.value)}
              />
            )}
            <details>
              <summary className="cursor-default text-caption">{t('Diagnostics')}</summary>
              <pre className="mt-1 max-h-64 overflow-y-auto rounded-(--radius-s) bg-fill p-2 text-[11px] leading-snug whitespace-pre-wrap">
                {diagnostics}
              </pre>
            </details>
            {problem.diagnostics.log.length > 0 && (
              <details>
                <summary className="cursor-default text-caption">
                  {t('Service log ({0} lines)', { 0: problem.diagnostics.log.length })}
                </summary>
                <pre className="mt-1 max-h-64 overflow-y-auto rounded-(--radius-s) bg-fill p-2 text-[11px] leading-snug whitespace-pre-wrap">
                  {problem.diagnostics.log.join('\n')}
                </pre>
              </details>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
