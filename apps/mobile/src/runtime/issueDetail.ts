import { useCallback, useEffect, useState } from 'react'
import type { IssueDetail, IssueRow } from '@ramu/shared/issues'
import { useStore } from './store'

/** What was read last while the app runs, so opening an issue again shows it at once. */
const read = new Map<string, IssueDetail>()
const KEPT = 30

/** An issue's description, comments and facts as its tracker shows them, read when it opens and on `reload`. */
export function useIssueDetail(row: IssueRow, online: boolean) {
  const { invoke } = useStore()
  const { host, issue } = row
  const key = `${host}:${issue.id}`
  const [answer, setAnswer] = useState<{ key: string; detail?: IssueDetail; error?: string }>({ key })
  const reload = useCallback(
    () =>
      invoke(host, 'issues.read', issue.id).then(
        (detail: IssueDetail) => {
          read.delete(key)
          read.set(key, detail)
          if (read.size > KEPT) read.delete(read.keys().next().value!)
          setAnswer({ key, detail })
        },
        (reason: unknown) => setAnswer({ key, error: reason instanceof Error ? reason.message : String(reason) }),
      ),
    [invoke, host, issue.id, key],
  )
  useEffect(() => {
    if (online) void reload()
  }, [online, reload])
  const mine = answer.key === key ? answer : null
  const detail = mine?.detail ?? read.get(key)
  const error = mine?.error ?? null
  return {
    detail,
    error,
    /** The host runs a Ramu that cannot read a whole issue yet. */
    old: !!error && /\bUnknown method\b/.test(error),
    loading: !detail && !error && online,
    reload,
  }
}
