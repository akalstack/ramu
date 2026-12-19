import { useState } from 'react'
import { ACTING_KINDS, displayName, reviewKinds } from '@ramu/shared/browseCatalog'
import { PERMISSION_LABEL, TRUST_LABEL, type InstalledPlugin, type PluginReview } from '@ramu/shared/plugins'
import { providerName } from '@ramu/shared/providers/providers'
import { cn } from 'cn'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionIcon } from '../connectors/parts'
import { TrustBadge } from './TrustBadge'

/**
 * The permission screen before a plugin is installed, or before an update that changes what it may do: who vouches
 * for it, where it comes from, and kind by kind what it adds. An update shows only what changes, with its changelog.
 * A community plugin asks once more before anything is written.
 */
export function PluginReviewDialog({
  review,
  onDone,
  onCancel,
}: {
  review: PluginReview
  onDone: (plugin: InstalledPlugin) => void
  onCancel: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const cancel = () => {
    void invoke('plugins.cancel', review.id).catch(() => {})
    onCancel()
  }
  const confirm = () => {
    if (review.extraConfirm && !asking) {
      setAsking(true)
      return
    }
    setBusy(true)
    setError(null)
    invoke('plugins.confirm', review.id, review.extraConfirm ? { community: true } : undefined).then(
      onDone,
      (reason) => {
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }
  if (asking)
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
  const update = review.update
  const ordered = reviewKinds(review)
  return (
    <Dialog
      title={
        update
          ? t('Update {name}', { name: displayName(review.name) })
          : review.claudeCode
            ? t('Use {name} on other providers', { name: displayName(review.name) })
            : t('Install {name}', { name: displayName(review.name) })
      }
      confirmLabel={update ? t('Update') : review.claudeCode ? t('Use') : t('Install')}
      busy={busy}
      error={error}
      onConfirm={confirm}
      onCancel={cancel}
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <ExtensionIcon name={review.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <TrustBadge trust={review.trust} />
              <span className="text-caption text-muted-foreground">
                {update
                  ? t('{from} → {to}', { from: update.fromVersion, to: review.version })
                  : t('Version {0}', { 0: review.version })}
                {review.author ? ` · ${review.author}` : ''}
                {review.license ? ` · ${review.license}` : ''}
              </span>
            </div>
            {review.description && <p className="m-0 text-control text-foreground">{review.description}</p>}
            <p className="m-0 text-caption text-muted-foreground">{t(TRUST_LABEL[review.trust].help)}</p>
          </div>
        </div>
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
      </div>
    </Dialog>
  )
}
