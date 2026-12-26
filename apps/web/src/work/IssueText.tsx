import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { IssueDetail, IssuePerson, IssueRow } from '@ramu/shared/issues'
import { labelColor } from '@ramu/shared/pullRequestPickers'
import { SERVICE_LINK_TARGET } from '@ramu/shared/browserLinks'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { CommentAvatar } from '../git/CommentAvatar'
import { keptPullRequestRead } from '../git/keptPullRequests'
import { queryInvokerFor } from '../git/hostQuery'
import { PullRequestMarkdown } from '../git/PullRequestMarkdown'
import { ipcQueryKeyOn } from '../dataQueries'
import { formatCount, formatLocale, t } from '../i18n'
import { errorText } from '../lib/errors'
import { timeAgo } from '../Menu'

/** The opened issue in full from its tracker, opening on what this device last read of it. */
export function useIssueDetail(row: IssueRow, online: boolean) {
  return useQuery({
    queryKey: ipcQueryKeyOn(row.host, 'issues.read', row.issue.id),
    queryFn: () => queryInvokerFor(row.host)('issues.read', row.issue.id),
    ...keptPullRequestRead(row.host, 'issues.read', row.issue.id),
    enabled: online,
    staleTime: 60_000,
    retry: false,
  })
}

const HEADING = 'm-0 flex h-6 items-center gap-1.5 text-caption font-semibold text-(--text-3)'

function Person({ person }: { person: IssuePerson }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <CommentAvatar name={person.name} url={person.avatarUrl} size={16} />
      <span className="min-w-0 truncate" title={person.name}>
        {person.name}
      </span>
    </span>
  )
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid min-h-7 grid-cols-[5.75rem_minmax(0,1fr)] items-center gap-2 py-0.5">
      <dt className="truncate text-caption text-(--text-3)">{name}</dt>
      <dd className="m-0 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-control text-foreground">
        {children}
      </dd>
    </div>
  )
}

/** Who the issue is for and how its tracker files it; what it has none of is left out. */
export function IssueFacts({ detail }: { detail: IssueDetail | undefined }) {
  if (!detail || !(detail.assignees.length || detail.labels.length || detail.milestone || detail.priority)) return null
  return (
    <dl className="m-0 flex flex-col">
      {detail.assignees.length > 0 && (
        <Fact name={t('Assignees')}>
          {detail.assignees.map((person) => (
            <Person key={person.name} person={person} />
          ))}
        </Fact>
      )}
      {detail.priority && <Fact name={t('Priority')}>{detail.priority}</Fact>}
      {detail.labels.length > 0 && (
        <Fact name={t('Labels')}>
          {detail.labels.map((label) => (
            <span key={label.name} className="inline-flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 flex-none rounded-full bg-(--text-3)"
                style={{ backgroundColor: labelColor(label.color) ?? undefined }}
              />
              <span className="min-w-0 truncate" title={label.name}>
                {label.name}
              </span>
            </span>
          ))}
        </Fact>
      )}
      {detail.milestone && <Fact name={t('Milestone')}>{detail.milestone}</Fact>}
    </dl>
  )
}

/** The issue's description and comments as its tracker shows them; the listed start of it while they cannot be read. */
export function IssueText({
  row,
  detail,
  loading,
  error,
  online,
  trackerName,
  hostName,
  onRetry,
}: {
  row: IssueRow
  detail: IssueDetail | undefined
  loading: boolean
  error: unknown
  online: boolean
  trackerName: string
  hostName: string
  onRetry: () => void
}) {
  const { issue } = row
  if (!detail && loading) return <LoadingLine />
  // A host whose Ramu cannot read a whole issue yet still gave the start of it.
  const old = !!error && /\bUnknown method\b/.test(errorText(error))
  return (
    <>
      <section className="flex flex-col gap-1">
        <h3 className={HEADING}>{t('Description')}</h3>
        {!detail && (
          <p role="status" className="m-0 flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
            {!online
              ? t('{0} is offline, so this is only the start of the issue.', { '0': hostName })
              : old
                ? t('Update Ramu on {0} to read the whole issue here.', { '0': hostName })
                : `${t('Could not read the whole issue.')} ${error ? errorText(error) : ''}`}
            {online && !old && (
              <Button variant="ghost" size="xs" onClick={onRetry}>
                {t('Try again')}
              </Button>
            )}
          </p>
        )}
        {(detail ? detail.body : issue.excerpt).trim() ? (
          <PullRequestMarkdown density="reply">{detail ? detail.body : issue.excerpt}</PullRequestMarkdown>
        ) : (
          <p className="m-0 text-caption text-muted-foreground">{t('No description.')}</p>
        )}
      </section>
      {detail && detail.comments.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className={HEADING}>
            {t('Comments')}
            <span className="font-normal tabular-nums">{formatCount(detail.comments.length)}</span>
          </h3>
          {detail.comments.map((comment) => (
            <article key={comment.id} className="flex flex-col gap-1.5 rounded-(--radius-m) bg-fill p-3">
              <div className="flex min-w-0 items-center gap-1.5 text-control">
                {comment.author ? (
                  <span className="min-w-0 font-medium">
                    <Person person={comment.author} />
                  </span>
                ) : (
                  <span className="font-medium">{t('Someone')}</span>
                )}
                {comment.at > 0 && (
                  <span
                    className="flex-none text-caption text-(--text-3) tabular-nums"
                    title={new Date(comment.at).toLocaleString(formatLocale())}
                  >
                    {timeAgo(comment.at)}
                  </span>
                )}
              </div>
              <PullRequestMarkdown>{comment.body}</PullRequestMarkdown>
            </article>
          ))}
        </section>
      )}
      {detail?.more && (
        <a
          href={issue.url}
          target={SERVICE_LINK_TARGET}
          rel="noreferrer"
          className="w-fit text-caption text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {t('Read the rest on {0}', { '0': trackerName })}
        </a>
      )}
    </>
  )
}
