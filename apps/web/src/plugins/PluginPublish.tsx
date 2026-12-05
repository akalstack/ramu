import { useState } from 'react'
import { Check, Copy, ExternalLink, Upload } from '@/icons'
import type {
  InstalledPlugin,
  PluginProblem,
  PluginPublication,
  PluginPublishCheck,
  PluginPublishFailure,
} from '@ramu/shared/plugins'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Dialog } from '../Menu'
import { t } from '../i18n'
import { invoke as onThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { useSettingsInvoke } from '../settings/SettingsScope'

const open = (url: string) => void onThisComputer('app.openExternal', url)
const openGitSettings = () =>
  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'git', target: 'Hosting accounts' } }))

/**
 * **Publish…** on a Development plugin: checks the folder as `ramu plugin check` does, asks once naming the GitHub
 * account, then makes the repository public, pushes a signed commit and opens the pull request to Ramu's index. The
 * card then waits for review with the pull request and an install link, and offers **Publish update** once the folder
 * changes.
 */
export function PluginPublish({ plugin, onChanged }: { plugin: InstalledPlugin; onChanged: () => void }) {
  const invoke = useSettingsInvoke()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<PluginPublishCheck | null>(null)
  const [problems, setProblems] = useState<PluginProblem[]>([])
  // Why the check before asking stopped (no GitHub sign-in); a stop while publishing comes back on the plugin.
  const [checkFailure, setCheckFailure] = useState<PluginPublishFailure | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [repoName, setRepoName] = useState(`${plugin.name}-ramu`)
  const [copied, setCopied] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  const start = () =>
    run(async () => {
      setProblems([])
      setCheckFailure(null)
      const check = await invoke('plugins.publishCheck', plugin.id)
      if (check.problems.length) setProblems(check.problems)
      else if (check.failure) setCheckFailure(check.failure)
      else setAsking(check)
    })
  const publish = (options?: { repoName: string }) =>
    run(async () => {
      setAsking(null)
      await invoke('plugins.publish', plugin.id, options)
      onChanged()
    })
  return (
    <>
      <PublishView
        publication={plugin.publication ?? null}
        failure={checkFailure ?? plugin.publishFailure ?? null}
        problems={problems}
        error={error}
        busy={busy}
        repoName={repoName}
        copied={copied}
        onPublish={() => void start()}
        onRepoName={setRepoName}
        onPublishAs={() => void publish({ repoName: repoName.trim() })}
        onCopy={(link) =>
          void navigator.clipboard.writeText(link).then(
            () => setCopied(true),
            (cause: unknown) => setError(errorText(cause)),
          )
        }
      />
      {asking?.account && (
        <Dialog
          title={asking.update ? t('Publish an update?') : t('Publish {0}?', { '0': plugin.name })}
          confirmLabel={asking.update ? t('Publish update') : t('Publish')}
          onCancel={() => setAsking(null)}
          onConfirm={() => void publish()}
        >
          <div className="flex flex-col gap-2 text-control">
            <p className="m-0">
              {asking.update
                ? t('Push a new signed commit to its public repository on {0} and update its pull request?', {
                    '0': asking.account,
                  })
                : t('Make a public repository on {0} and send it to Ramu’s plugin index?', { '0': asking.account })}
            </p>
            <p className="m-0 text-caption text-muted-foreground">
              {t(
                'Everything in its folder becomes public. Keys saved on this card stay on the host. A maintainer reviews it before it is listed.',
              )}
            </p>
          </div>
        </Dialog>
      )}
    </>
  )
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="m-0 text-caption text-bad">
      {children}
    </p>
  )
}

/** The publishing row on a Development plugin's card, by where publishing is. */
export function PublishView({
  publication,
  failure,
  problems,
  error,
  busy,
  repoName,
  copied,
  onPublish,
  onRepoName,
  onPublishAs,
  onCopy,
}: {
  publication: PluginPublication | null
  failure: PluginPublishFailure | null
  problems: PluginProblem[]
  error: string | null
  busy: boolean
  repoName: string
  copied: boolean
  onPublish: () => void
  onRepoName: (name: string) => void
  onPublishAs: () => void
  onCopy: (link: string) => void
}) {
  const waiting = !!publication?.pullRequest && !publication.listed
  const status = !publication
    ? t('Make it public and send it to Ramu’s plugin index, so anyone can install it.')
    : publication.listed && !publication.changed
      ? t('Listed in Ramu’s plugins.')
      : waiting
        ? t('Waiting for review in Ramu’s plugin index.')
        : publication.changed
          ? t('The folder changed since it was published.')
          : t('Published to {0}.', { '0': publication.repo })
  return (
    <section
      aria-label={t('Publishing')}
      className="flex flex-col gap-2 rounded-(--radius-s) bg-fill px-3 py-2 text-caption"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span className="text-control text-foreground">
            {!publication
              ? t('Publish')
              : publication.listed && !publication.changed
                ? t('In Ramu’s plugins')
                : waiting
                  ? t('Waiting for review')
                  : t('Published')}
          </span>
          <span className="text-muted-foreground">{status}</span>
        </span>
        {(!publication || publication.changed) && (
          <Button size="sm" variant="secondary" className="flex-none" disabled={busy} onClick={onPublish}>
            <Upload size={13} />
            {publication ? t('Publish update') : t('Publish…')}
          </Button>
        )}
      </div>
      {publication && (
        <div className="flex flex-wrap items-center gap-2">
          {publication.pullRequest && (
            <Button size="sm" variant="ghost" onClick={() => open(publication.pullRequest!.url)}>
              <ExternalLink size={13} />
              {t('Pull request #{0}', { '0': String(publication.pullRequest.number) })}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => open(`https://github.com/${publication.repo}`)}>
            <ExternalLink size={13} />
            {publication.repo}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onCopy(publication.installLink)}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? t('Copied') : t('Copy install link')}
          </Button>
        </div>
      )}
      {problems.length > 0 && (
        <div className="flex flex-col gap-1">
          <Problem>{t('Fix these problems before publishing:')}</Problem>
          {problems.map((problem) => (
            <Problem key={`${problem.file}:${problem.message}`}>{`${problem.file}: ${problem.message}`}</Problem>
          ))}
        </div>
      )}
      {failure && (
        <div className="flex flex-col gap-2">
          <Problem>{failure.message}</Problem>
          {failure.kind === 'sign-in' ? (
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={openGitSettings}>
                {t('Open Git settings')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={onPublish}>
                {t('Try again')}
              </Button>
            </span>
          ) : failure.kind === 'name-taken' ? (
            <span className="flex items-center gap-2">
              <Input
                aria-label={t('Repository name')}
                value={repoName}
                maxLength={100}
                onChange={(event) => onRepoName(event.target.value)}
              />
              <Button
                size="sm"
                variant="secondary"
                className="flex-none"
                disabled={busy || !/^[A-Za-z0-9_.-]{1,100}$/.test(repoName.trim())}
                onClick={onPublishAs}
              >
                {t('Publish as {0}', { '0': repoName.trim() })}
              </Button>
            </span>
          ) : (
            <span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={onPublish}>
                {t('Try again')}
              </Button>
            </span>
          )}
        </div>
      )}
      {error && <Problem>{error}</Problem>}
    </section>
  )
}
