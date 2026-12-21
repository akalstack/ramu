import { useEffect, useState } from 'react'
import { ACTING_KINDS, displayName, reviewKinds } from '@ramu/shared/browseCatalog'
import { PERMISSION_LABEL, TRUST_LABEL, type InstalledPlugin, type PluginReview } from '@ramu/shared/plugins'
import type { PluginReviews, ReviewAsk } from '@ramu/shared/pluginReviews'
import { providerName } from '@ramu/shared/providers/providers'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionIcon } from '../connectors/parts'
import { TrustBadge } from './TrustBadge'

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
 * The permission screen before a plugin is installed, or before an update that changes what it may do: who vouches
 * for it, where it comes from, and kind by kind what it adds. An update shows only what changes, with its changelog.
 * A community plugin asks once more before anything is written. It opens at once on what the list knows; confirming
 * waits until the permissions of the exact commit are on the screen.
 */
export function PluginReviewDialog({
  ask,
  reviews,
  onDone,
  onCancel,
}: {
  ask: ReviewAsk
  reviews: PluginReviews
  onDone: (plugin: InstalledPlugin) => void
  onCancel: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const { review, failed, again } = useReview(reviews, ask)
  const confirm = () => {
    if (!review) return
    if (review.extraConfirm && !asking) {
      setAsking(true)
      return
    }
    setBusy(true)
    setError(null)
    reviews.used(ask)
    invoke('plugins.confirm', review.id, review.extraConfirm ? { community: true } : undefined).then(
      onDone,
      (reason) => {
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }
  if (asking && review)
    return (
      <Dialog
        title={review.claudeCode ? t('Use a community plugin?') : t('Install a community plugin?')}
        confirmLabel={review.claudeCode ? t('Use anyway') : t('Install anyway')}
        danger
        busy={busy}
        error={error}
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      >
        <p className="m-0 text-control text-foreground">
          {review.claudeCode
            ? t(
                'Nobody has reviewed {name}. It comes from a Claude Code marketplace and Ramu has not checked what it does. Its servers will run on this host for every provider you add it to. Use it only if you trust {author}.',
                { name: displayName(review.name), author: review.author ?? t('its author') },
              )
            : t(
                'Nobody has reviewed {name}. Its author signed it, but Ramu has not checked what it does. Install it only if you trust {author}.',
                { name: displayName(review.name), author: review.author ?? t('its author') },
              )}
        </p>
      </Dialog>
    )
  // What the list said stands until the review answers; from then on only the review's own words are shown.
  const known = review ?? ask
  const kind = !review ? ask.kind : review.update ? 'update' : review.claudeCode ? 'share' : 'install'
  const fromVersion = review ? review.update?.fromVersion : ask.fromVersion
  const name = displayName(known.name)
  return (
    <Dialog
      title={
        kind === 'update'
          ? t('Update {name}', { name })
          : kind === 'share'
            ? t('Use {name} on other providers', { name })
            : t('Install {name}', { name })
      }
      confirmLabel={kind === 'update' ? t('Update') : kind === 'share' ? t('Use') : t('Install')}
      confirmDisabled={!review}
      busy={busy}
      error={error}
      onConfirm={confirm}
      onCancel={onCancel}
      footerLeading={
        !review && (
          <span className="mr-auto text-caption text-muted-foreground">
            {t('You can continue once its permissions are shown.')}
          </span>
        )
      }
    >
      {/* One height for every state, so nothing moves when the permissions come in. */}
      <div className="dialog-wide flex h-[min(480px,calc(100vh-200px))] min-w-0 flex-col gap-3 overflow-y-auto pr-2">
        <div className="flex min-w-0 items-start gap-3">
          <ExtensionIcon name={known.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {known.trust && <TrustBadge trust={known.trust} />}
              <span className="text-caption text-muted-foreground">
                {[
                  known.version &&
                    (fromVersion
                      ? t('{from} → {to}', { from: fromVersion, to: known.version })
                      : t('Version {0}', { 0: known.version })),
                  known.author,
                  review?.license,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            {known.description && <p className="m-0 text-control text-foreground">{known.description}</p>}
            {known.trust && (
              <p className="m-0 text-caption text-muted-foreground">{t(TRUST_LABEL[known.trust].help)}</p>
            )}
          </div>
        </div>
        {review ? <Permissions review={review} /> : <Waiting ask={ask} failed={failed} onAgain={again} />}
      </div>
    </Dialog>
  )
}

/** Where the permissions come in: what the plugin's entry says it adds, with the read's progress or why it failed. */
function Waiting({ ask, failed, onAgain }: { ask: ReviewAsk; failed: string | null; onAgain: () => void }) {
  return (
    <>
      {/* The source line's place. */}
      <p className="m-0 h-4 flex-none" aria-hidden="true" />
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
    </>
  )
}

/** Where a reviewed plugin comes from and, kind by kind, what it may do. */
function Permissions({ review }: { review: PluginReview }) {
  const update = review.update
  const ordered = reviewKinds(review)
  return (
    <>
      <p
        className="m-0 truncate font-mono text-caption text-muted-foreground"
        title={`${review.source.location}${review.source.commit ? `@${review.source.commit}` : ''}`}
      >
        {review.source.location}
        {review.source.commit ? ` @ ${review.source.commit.slice(0, 12)}` : ''}
        {review.source.signedBy ? ` · ${t('signed by {0}', { 0: review.source.signedBy })}` : ''}
      </p>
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
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {ordered.map((kind) => (
              <li
                key={kind}
                className={cn(
                  'flex flex-col gap-1 rounded-(--radius-s) px-3 py-2 shadow-[inset_0_0_0_1px_var(--line)]',
                  ACTING_KINDS.includes(kind) && 'bg-fill',
                )}
              >
                <span className="text-caption font-medium text-foreground">{t(PERMISSION_LABEL[kind])}</span>
                <span className="flex flex-wrap gap-1">
                  {(update ? update.diff[kind].added : review.permissions[kind]).map((value) => (
                    <code
                      key={`+${value}`}
                      className={cn(
                        'rounded-(--radius-xs) px-1.5 py-0.5 font-mono text-caption',
                        update ? 'bg-fill text-foreground' : 'bg-(--code-bg) text-foreground',
                      )}
                    >
                      {update ? `+ ${value}` : value}
                    </code>
                  ))}
                  {update?.diff[kind].removed.map((value) => (
                    <code
                      key={`-${value}`}
                      className="rounded-(--radius-xs) bg-(--code-bg) px-1.5 py-0.5 font-mono text-caption text-muted-foreground line-through"
                    >
                      {value}
                    </code>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {update?.changelog && (
        <section className="flex flex-col gap-1.5" aria-label={t('Changelog')}>
          <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Changelog')}</h4>
          <pre className="m-0 max-h-48 overflow-auto rounded-(--radius-s) bg-(--code-bg) p-2.5 font-mono text-caption whitespace-pre-wrap text-foreground">
            {update.changelog}
          </pre>
        </section>
      )}
      {review.scripts.length > 0 && (
        <section className="flex flex-col gap-1.5" aria-label={t('Scripts its skills bring')}>
          <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Scripts its skills bring')}</h4>
          {review.scripts.map((script) => (
            <details key={`${script.skill}/${script.path}`}>
              <summary className="cursor-pointer font-mono text-caption">
                {script.skill}/{script.path}
              </summary>
              {script.text === null ? (
                <p className="m-0 text-caption text-muted-foreground">
                  {t('This file is binary or too large to show here.')}
                </p>
              ) : (
                <pre className="m-0 max-h-48 overflow-auto rounded-(--radius-s) bg-(--code-bg) p-2.5 font-mono text-caption whitespace-pre-wrap text-foreground">
                  {script.text}
                </pre>
              )}
            </details>
          ))}
        </section>
      )}
      {review.claudeCode && (
        <p className="m-0 text-caption text-muted-foreground">
          {t('Claude Code keeps its own copy. These providers get the skills and servers above: {0}.', {
            0: review.claudeCode.providers.map(providerName).join(', '),
          })}
          {review.claudeCode.claudeOnly.length > 0 &&
            ` ${t('Only Claude Code runs: {0}.', { 0: review.claudeCode.claudeOnly.map((part) => t(part)).join(', ') })}`}
        </p>
      )}
      {review.unused.length > 0 && (
        <p className="m-0 text-caption text-muted-foreground">
          {review.claudeCode
            ? t('Left out: {0}.', { 0: review.unused.join(' ') })
            : t('Ramu does not run these parts: {0}.', { 0: review.unused.join(', ') })}
        </p>
      )}
      <p className="m-0 text-caption text-muted-foreground">
        {t('Its tools still ask before they run, as any connector or server does, until you let them.')}
      </p>
    </>
  )
}
