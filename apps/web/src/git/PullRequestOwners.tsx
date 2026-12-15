import { avatarStack, pullRequestPeople } from '@ramu/shared/pullRequestPeople'
import type { PullRequestSummary } from '@ramu/shared/types'
import { CommentAvatar } from './CommentAvatar'
import { t } from '../i18n'

/**
 * Who a pull request belongs to, at the top of its detail: the author's and assignees' faces overlapped (three, then
 * "+N"), each named in its tooltip, then "by <author>". Pictures come through the host; without one, initials.
 */
export function PullRequestOwners({
  pr,
}: {
  pr: Pick<PullRequestSummary, 'author' | 'authorAvatarUrl' | 'assignees'>
}) {
  const people = pullRequestPeople(pr)
  if (!people.length) return null
  const { shown, extra } = avatarStack(people)
  const name = (person: (typeof people)[number]) =>
    person.role === 'author' ? t('by {0}', { 0: person.login }) : t('Assigned to {0}', { 0: person.login })
  return (
    <span className="inline-flex flex-none items-center gap-1.5" data-pr-people={people.length}>
      <span className="flex items-center" role="list" aria-label={people.map(name).join(', ')}>
        {shown.map((person, index) => (
          <span
            key={person.login}
            role="listitem"
            title={name(person)}
            className="rounded-full ring-2 ring-background"
            style={{ marginLeft: index ? -6 : 0, zIndex: shown.length - index }}
          >
            <CommentAvatar name={person.login} url={person.avatarUrl} size={20} />
          </span>
        ))}
        {extra > 0 && (
          <span
            role="listitem"
            title={people.slice(shown.length).map(name).join(', ')}
            className="-ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-fill px-1 text-micro font-medium text-muted-foreground ring-2 ring-background tabular-nums"
          >
            {t('+{0}', { 0: extra })}
          </span>
        )}
      </span>
      {pr.author && <span className="text-muted-foreground">{t('by {0}', { 0: pr.author })}</span>}
    </span>
  )
}
