import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { IssueDetail, IssueRow } from '@ramu/shared/issues'
import { font, radius, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { ago, useSay } from '../i18n'
import { LoadingLine } from './LoadingLine'
import { PullRequestMarkdown } from './PullRequestMarkdown'
import { Button, T } from './ui'

/** What an issue's sheet read last while the app runs, so opening it again shows it at once. */
const read = new Map<string, IssueDetail>()
const KEPT = 30

/**
 * An issue's description and comments as its tracker shows them, with who and what it is marked with. The listed start
 * of it stands in while the host is out of reach or runs a Ramu too old to read it whole.
 */
export function IssueText({ row, online }: { row: IssueRow; online: boolean }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const { host, issue } = row
  const key = `${host}:${issue.id}`
  const [detail, setDetail] = useState(() => read.get(key))
  const [error, setError] = useState<string | null>(null)
  const { invoke } = store
  const load = useCallback(() => {
    setError(null)
    return invoke(host, 'issues.read', issue.id).then(
      (answer: IssueDetail) => {
        read.delete(key)
        read.set(key, answer)
        if (read.size > KEPT) read.delete(read.keys().next().value!)
        setDetail(answer)
      },
      (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)),
    )
  }, [invoke, host, issue.id, key])
  useEffect(() => {
    if (online) void load()
  }, [online, load])
  if (!detail && online && !error) return <LoadingLine />
  const facts = detail
    ? [
        detail.author ? say('Opened by {0} {1}', { 0: detail.author.name, 1: ago(detail.createdAt) }) : null,
        detail.assignees.length
          ? `${say('Assignees')}: ${detail.assignees.map((person) => person.name).join(', ')}`
          : null,
        detail.priority ? `${say('Priority')}: ${detail.priority}` : null,
        detail.labels.length ? `${say('Labels')}: ${detail.labels.map((label) => label.name).join(', ')}` : null,
        detail.milestone ? `${say('Milestone')}: ${detail.milestone}` : null,
      ].filter(Boolean)
    : []
  const old = !!error && /\bUnknown method\b/.test(error)
  const name = store.computers.find((pc) => pc.id === host)?.name ?? ''
  const body = (detail ? detail.body : issue.excerpt).trim()
  return (
    <View style={{ gap: space.m, paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.l }}>
      {facts.length ? (
        <T size={font.control} tone="text2">
          {facts.join('\n')}
        </T>
      ) : null}
      {!detail ? (
        <T size={font.control} tone="text2">
          {!online
            ? say('{0} is offline, so this is only the start of the issue.', { 0: name })
            : old
              ? say('Update Ramu on {0} to read the whole issue here.', { 0: name })
              : `${say('Could not read the whole issue.')} ${error ?? ''}`}
        </T>
      ) : null}
      {!detail && online && !old ? (
        <Button kind="secondary" title={say('Try again')} onPress={() => void load()} />
      ) : null}
      {body ? (
        <PullRequestMarkdown name={`issue:${issue.url}`} text={body} density="reply" />
      ) : (
        <T size={font.control} tone="text2">
          {say('No description.')}
        </T>
      )}
      {detail?.comments.map((comment) => (
        <View
          key={comment.id}
          style={{ gap: space.xs, borderRadius: radius.m, backgroundColor: c.fill, padding: space.m }}
        >
          <T size={font.control} weight="500">
            {comment.author?.name ?? say('Someone')}
            <T size={font.caption} tone="text2">
              {comment.at ? `  ${ago(comment.at)}` : ''}
            </T>
          </T>
          <PullRequestMarkdown name={`issue-comment:${comment.id}`} text={comment.body} />
        </View>
      ))}
      {detail?.more ? (
        <T size={font.control} tone="text2">
          {say('The rest of this issue is on its own page in the browser.')}
        </T>
      ) : null}
    </View>
  )
}
