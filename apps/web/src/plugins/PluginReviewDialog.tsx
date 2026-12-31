import { useEffect, useState } from 'react'
import { ACTING_KINDS, displayName, reviewKinds } from '@ramu/shared/browseCatalog'
import { batchProblem, claudeCodeProviderNote, type ClaudeCodeBatchResult } from '@ramu/shared/claudeCodePlugins'
import { pluginLabel, secondQuestion, shownOrigin, versionChange } from '@ramu/shared/pluginOrigin'
import { PERMISSION_LABEL, type InstalledPlugin, type PermissionKind, type PluginReview } from '@ramu/shared/plugins'
import { canInstallFor, defaultPluginUse, installButtonLabel, type PluginUse } from '@ramu/shared/pluginUse'
import type { PluginReviews, ReviewAsk } from '@ramu/shared/pluginReviews'
import type { Project } from '@ramu/shared/types'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostPreferences } from '../connectors/hostLogins'
import { useLoginNames } from '../connectors/loginNames'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionIcon } from '../connectors/parts'
import { ClaudeBatchStatus } from './ClaudeBatchStatus'
import { PluginUsePicker } from './PluginUsePicker'
import { TrustBadge } from './TrustBadge'
import { useLeavable } from '../connectors/hostWork'

/** Permission kinds that are never folded away because they act silently or hold secrets. */
const NEVER_FOLDED: readonly PermissionKind[] = ['commands', 'secrets']

/** The review an open screen shows: the one already read at once, else the read it waits for, and why that failed. */
function useReview(reviews: PluginReviews, ask: ReviewAsk) {
  const [review, setReview] = useState(() => reviews.peek(ask))
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let open = true
    reviews.read(ask).then(
      (next) => open && setReview(next),
      (reason) => open && setFailed(errorText(reason)),
    )
    return () => {
      open = false
    }
  }, [reviews, ask, attempt])
  const again = () => {
    setFailed(null)
    setAttempt((count) => count + 1)
  }
  return { review, failed, again }
}

/**
 * One install / update dialog for both Ramu plugins and Claude Code plugins:
 * 1. What it is (with source folded away)
 * 2. Who gets it (providers, logins, searchable projects) — hidden when the host lacks `useChoice`
 * 3. What it adds and may do (compact foldable counts; commands, secrets and scripts never folded)
 * 4. Folded `claude` commands for Claude Code plugins, run only after Install, with partial failure retry
 */
export function PluginReviewDialog({
  ask,
  reviews,
  projects = [],
  onDone,
  onCancel,
}: {
  ask: ReviewAsk
  reviews: PluginReviews
  projects?: readonly Project[]
  /** `shown` is false when the dialog was closed before the install ended. */
  onDone: (plugin: InstalledPlugin | null, shown: boolean) => void
  onCancel: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const config = useHostPreferences().providerBinaries
  const loginsOf = useLoginNames()
  const [busy, setBusy] = useState(false)
  const leavable = useLeavable()
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [use, setUse] = useState<PluginUse>(() => defaultPluginUse())
  const [batchResult, setBatchResult] = useState<ClaudeCodeBatchResult | null>(null)
  const { review, failed, again } = useReview(reviews, ask)

  const loginLabel = (accountId: string) =>
    loginsOf['claude-code']?.find((login) => login.id === accountId)?.name ??
    (accountId === 'default' ? t('Default login') : accountId)

  const isClaudeOffer = ask.kind === 'claude-install' || review?.claudeCode?.offer === true
  const isClaudePlugin = !!ask.claudeCodeId || !!review?.claudeCode
  const showUsePicker = review?.useChoice === true
  const allowed = canInstallFor(use)
  const community = review?.extraConfirm === true || ask.trust === 'community'

  const runClaudeInstall = (retryAccounts?: string[]) => {
    const claudeId = ask.claudeCodeId ?? ask.target
    setBusy(true)
    setError(null)
    invoke('claudePlugins.install', {
      id: claudeId,
      use,
      community: true,
      ...(retryAccounts ? { accounts: retryAccounts } : {}),
    }).then(
      (result) => {
        setBusy(false)
        const merged =
          retryAccounts && batchResult
            ? {
                ...result,
                results: [
                  ...batchResult.results.filter((entry) => !retryAccounts.includes(entry.accountId)),
                  ...result.results,
                ],
              }
            : result
        setBatchResult(merged)
        const problem = batchProblem(merged)
        if (!problem) onDone(merged.mirror ?? null, leavable.open())
        else leavable.failedLater(problem)
      },
      (reason) => {
        if (leavable.failedLater(reason)) return
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }
  const confirm = () => {
    if (!review) return
    if (showUsePicker && !allowed.ok) return
    if (review.extraConfirm && !asking) {
      setAsking(true)
      return
    }
    if (isClaudeOffer) {
      runClaudeInstall()
      return
    }
    setBusy(true)
    setError(null)
    reviews.used(ask)
    const options =
      review.extraConfirm || showUsePicker
        ? {
            ...(review.extraConfirm ? { community: true } : {}),
            ...(showUsePicker ? { use } : {}),
          }
        : undefined
    invoke('plugins.confirm', review.id, options).then(
      (installed) => onDone(installed, leavable.open()),
      (reason) => {
        if (leavable.failedLater(reason)) return
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }

  // An older host says only that a Claude Code plugin is one; the row it was opened from knows its marketplace.
  const origin = shownOrigin(review?.origin ?? ask.origin)
  if (asking && review) {
    const question = secondQuestion(review, origin)
    const values = {
      name: displayName(review.name),
      author: review.author ?? t('its author'),
      marketplace: origin?.kind === 'marketplace' ? origin.name : '',
    }
    return (
      <Dialog
        title={t(question.title, values)}
        confirmLabel={review.claudeCode ? t('Use anyway') : t('Install anyway')}
        danger
        initialFocus="cancel"
        busy={busy}
        leavable
        error={error}
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      >
        <p className="m-0 text-control text-foreground">{t(question.text, values)}</p>
      </Dialog>
    )
  }
  // What the list said stands until the review answers; from then on only the review's own words are shown.
  const known = review ?? ask
  const kind = !review
    ? ask.kind
    : review.update
      ? 'update'
      : isClaudeOffer
        ? 'claude-install'
        : review.claudeCode
          ? 'share'
          : 'install'
  const source = review ? review.source : ask
  const version = versionChange(
    t,
    review
      ? { version: review.update?.fromVersion, commit: review.update?.fromCommit }
      : { version: ask.fromVersion, commit: ask.fromCommit },
    { version: known.version, commit: source.commit },
  )
  const label = known.trust && pluginLabel(known.trust, origin)
  const name = displayName(known.name)
  const confirmLabel = kind === 'update' ? t('Update') : showUsePicker ? installButtonLabel(use, kind, t) : t('Install')
  const disabledReason = !review
    ? t('You can continue once its permissions are shown.')
    : showUsePicker && !allowed.ok
      ? t(allowed.reason)
      : null
  const claudeCommands = (() => {
    if (!isClaudePlugin) return []
    const base = review?.claudeCode?.commands ?? ask.commands ?? []
    if (!base.length) return []
    const claudeLogins = loginsOf['claude-code']
    if (!use.providers.includes('claude-code')) return []
    const chosen = use.logins?.['claude-code']
    const targeted = claudeLogins?.length
      ? chosen === undefined
        ? claudeLogins
        : claudeLogins.filter((login) => chosen.includes(login.id))
      : [{ id: 'default', name: t('Default login') }]
    return targeted.flatMap((login) => base.map((cmd) => ({ login: login.name, command: cmd })))
  })()

  return (
    <Dialog
      title={kind === 'update' ? t('Update {name}', { name }) : t('Install {name}', { name })}
      confirmLabel={confirmLabel}
      confirmDisabled={!!disabledReason || busy}
      initialFocus={community ? 'cancel' : 'confirm'}
      busy={busy}
      leavable
      error={error}
      onConfirm={confirm}
      onCancel={onCancel}
      footerLeading={
        disabledReason && <span className="mr-auto text-caption text-muted-foreground">{disabledReason}</span>
      }
    >
      {/* One height for every state, so nothing jumps when the permissions come in. */}
      <div className="dialog-wide flex h-[min(560px,calc(100vh-190px))] min-w-0 flex-col gap-3 overflow-y-auto pr-2">
        <div className="flex min-w-0 items-start gap-3">
          <ExtensionIcon name={known.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {known.trust && <TrustBadge trust={known.trust} origin={origin} />}
              <span className="text-caption text-muted-foreground">
                {[version, known.author, review?.license].filter(Boolean).join(' · ')}
              </span>
            </div>
            {known.description && <p className="m-0 text-control text-foreground">{known.description}</p>}
            {label && <p className="m-0 text-caption text-muted-foreground">{t(label.help, label.values)}</p>}
          </div>
        </div>

        {review && (
          <details className="text-caption text-muted-foreground">
            <summary className="cursor-default select-none font-medium text-(--text-3)">{t('Source')}</summary>
            <p
              className="m-0 mt-1 break-all font-mono text-caption text-muted-foreground"
              title={`${review.source.location}${review.source.commit ? `@${review.source.commit}` : ''}`}
            >
              {review.source.location}
              {review.source.commit ? ` @ ${review.source.commit.slice(0, 12)}` : ''}
              {review.source.signedBy ? ` · ${t('signed by {0}', { 0: review.source.signedBy })}` : ''}
            </p>
          </details>
        )}

        {batchResult && (
          <ClaudeBatchStatus
            result={batchResult}
            labelFor={loginLabel}
            busy={busy}
            onRetry={(failedAccounts) => runClaudeInstall(failedAccounts)}
          />
        )}

        {showUsePicker && kind !== 'update' && (
          <PluginUsePicker
            value={use}
            onChange={setUse}
            projects={projects}
            loginsOf={loginsOf}
            config={config}
            disabled={busy}
            providerNote={
              review?.claudeCode
                ? (provider) =>
                    claudeCodeProviderNote(
                      review.claudeCode!.counts ?? {
                        skills: review.permissions.skills.length,
                        mcp: review.permissions.mcpServers.length,
                      },
                      review.claudeCode!.claudeOnly,
                      provider,
                      t,
                    )
                : undefined
            }
            claudeNote={
              isClaudePlugin
                ? t(
                    'Repositories apply to other providers. Claude Code loads its own copy on the chosen Claude logins.',
                  )
                : undefined
            }
          />
        )}

        {claudeCommands.length > 0 && (
          <details className="rounded-(--radius-s) bg-fill px-3 py-2 text-caption text-muted-foreground">
            <summary className="cursor-default select-none font-medium text-foreground">
              {t('Commands to run')} ({claudeCommands.length})
            </summary>
            <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0 font-mono text-caption text-foreground">
              {claudeCommands.map((entry, idx) => (
                <li key={`${entry.login}:${idx}`} className="break-all">
                  <span className="text-muted-foreground">{entry.login}:</span> {entry.command}
                </li>
              ))}
            </ul>
            <p className="m-0 mt-1.5 text-caption text-muted-foreground">
              {t('Nothing runs until you press Install.')}
            </p>
          </details>
        )}

        {review ? <Permissions review={review} /> : <Waiting ask={ask} failed={failed} onAgain={again} />}
      </div>
    </Dialog>
  )
}

/** Where the permissions come in: what the plugin's entry says it adds, with the read's progress or why it failed. */
function Waiting({ ask, failed, onAgain }: { ask: ReviewAsk; failed: string | null; onAgain: () => void }) {
  return (
    <section className="flex flex-col gap-2" aria-label={t('What it adds')} aria-busy={!failed}>
      <h4 className="m-0 text-caption font-medium text-(--text-3)">
        {ask.kind === 'update' ? t('What changes') : t('What it adds and may do')}
      </h4>
      {failed ? (
        <div className="flex items-center justify-between gap-3">
          <p role="alert" className="m-0 min-w-0 text-control break-words text-bad">
            {failed}
          </p>
          <Button size="sm" variant="secondary" onClick={onAgain}>
            {t('Try again')}
          </Button>
        </div>
      ) : (
        <LoadingLine label={t('Reading its permissions…')} className="justify-start px-0 py-1" />
      )}
      {ask.kind !== 'update' && ask.adds.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {ask.adds.map((part) => (
            <li key={`${part.kind}:${part.name}`} className="flex h-7 flex-none items-center gap-2 text-control">
              <span className="w-36 flex-none truncate text-muted-foreground">{t(part.kind)}</span>
              <span className="min-w-0 truncate text-foreground">{part.name}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Compact list of permissions: commands, secrets and scripts are NEVER folded away; other kinds fold to counts. */
function Permissions({ review }: { review: PluginReview }) {
  const update = review.update
  const ordered = reviewKinds(review)
  const itemsOf = (kind: PermissionKind) => (update ? update.diff[kind].added : review.permissions[kind])
  const removedOf = (kind: PermissionKind) => update?.diff[kind].removed ?? []
  const mustShow = ordered.filter(
    (kind) => NEVER_FOLDED.includes(kind) || (update?.widens && ACTING_KINDS.includes(kind)),
  )
  const foldable = ordered.filter((kind) => !mustShow.includes(kind))

  return (
    <>
      <section className="flex flex-col gap-2" aria-label={t('What it adds')}>
        <h4 className="m-0 text-caption font-medium text-(--text-3)">
          {update
            ? update.widens
              ? t('This update lets it do more')
              : t('What changes')
            : t('What it adds and may do')}
        </h4>
        {ordered.length === 0 ? (
          <p className="m-0 text-control text-muted-foreground">
            {update ? t('Nothing it may do changes.') : t('It adds nothing Ramu runs.')}
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {mustShow.map((kind) => (
              <div
                key={kind}
                className="flex flex-col gap-1 rounded-(--radius-s) bg-fill px-3 py-2 [box-shadow:inset_0_0_0_1px_var(--line)]"
              >
                <span className="text-caption font-medium text-foreground">{t(PERMISSION_LABEL[kind])}</span>
                <span className="flex flex-wrap gap-1">
                  {itemsOf(kind).map((value) => (
                    <code
                      key={`+${value}`}
                      className="rounded-(--radius-xs) bg-(--code-bg) px-1.5 py-0.5 font-mono text-caption text-foreground"
                    >
                      {update ? `+ ${value}` : value}
                    </code>
                  ))}
                  {removedOf(kind).map((value) => (
                    <code
                      key={`-${value}`}
                      className="rounded-(--radius-xs) bg-(--code-bg) px-1.5 py-0.5 font-mono text-caption text-muted-foreground line-through"
                    >
                      {value}
                    </code>
                  ))}
                </span>
              </div>
            ))}
            {foldable.length > 0 && (
              <ul className="m-0 flex list-none flex-col divide-y divide-(--line)/50 rounded-(--radius-s) bg-fill px-3 py-1">
                {foldable.map((kind) => {
                  const added = itemsOf(kind)
                  const removed = removedOf(kind)
                  const count = added.length + removed.length
                  return (
                    <li key={kind} className="py-1.5">
                      <details>
                        <summary className="flex cursor-default select-none items-center justify-between gap-2 text-control text-foreground">
                          <span className={cn(ACTING_KINDS.includes(kind) && 'font-medium')}>
                            {t(PERMISSION_LABEL[kind])}
                          </span>
                          <span className="text-caption text-muted-foreground tabular-nums">{count}</span>
                        </summary>
                        <div className="mt-1.5 flex flex-wrap gap-1 pl-1">
                          {added.map((value) => (
                            <code
                              key={`+${value}`}
                              className="rounded-(--radius-xs) bg-(--code-bg) px-1.5 py-0.5 font-mono text-caption text-foreground"
                            >
                              {update ? `+ ${value}` : value}
                            </code>
                          ))}
                          {removed.map((value) => (
                            <code
                              key={`-${value}`}
                              className="rounded-(--radius-xs) bg-(--code-bg) px-1.5 py-0.5 font-mono text-caption text-muted-foreground line-through"
                            >
                              {value}
                            </code>
                          ))}
                        </div>
                      </details>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </section>
      {update?.changelog && (
        <section className="flex flex-col gap-1.5" aria-label={t('Changelog')}>
          <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Changelog')}</h4>
          <pre className="m-0 max-h-48 overflow-y-auto rounded-(--radius-s) bg-(--code-bg) p-2.5 font-mono text-caption whitespace-pre-wrap text-foreground">
            {update.changelog}
          </pre>
        </section>
      )}
      {review.scripts.length > 0 && (
        <section
          className="flex flex-col gap-1.5 rounded-(--radius-s) bg-fill px-3 py-2 [box-shadow:inset_0_0_0_1px_var(--line)]"
          aria-label={t('Scripts its skills bring')}
        >
          <h4 className="m-0 text-caption font-medium text-foreground">
            {t('Scripts its skills bring')} ({review.scripts.length})
          </h4>
          {review.scripts.map((script) => (
            <div key={`${script.skill}/${script.path}`} className="flex flex-col gap-1">
              <span className="font-mono text-caption font-medium text-foreground">
                {script.skill}/{script.path}
              </span>
              {script.text === null ? (
                <p className="m-0 text-caption text-muted-foreground">
                  {t('This file is binary or too large to show here.')}
                </p>
              ) : (
                <pre className="m-0 max-h-40 overflow-y-auto rounded-(--radius-xs) bg-(--code-bg) p-2 font-mono text-caption whitespace-pre-wrap text-foreground">
                  {script.text}
                </pre>
              )}
            </div>
          ))}
        </section>
      )}
      {review.unused.length > 0 && (
        <p className="m-0 text-caption text-muted-foreground">
          {review.claudeCode
            ? t('Left out: {0}.', { 0: review.unused.join(' ') })
            : t('Ramu does not run these parts: {0}.', { 0: review.unused.join(', ') })}
        </p>
      )}
      <p className="m-0 text-caption text-muted-foreground">
        {t('Its tools follow each thread’s access mode, like any connector’s or server’s.')}
      </p>
    </>
  )
}
