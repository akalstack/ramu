// A "Check failed" routine's branches on the phone, as on the desktop: each repository's default branch, other branches
// by name, the person's open pull requests, and how the routine's last look at CI went.
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import {
  CHECK_HOST_NAMES,
  MAX_CHECK_TARGETS,
  checkStatusText,
  namedBranches,
  toggleTarget,
  watchesBranch,
  type CheckRepository,
} from '@ramu/shared/checkTriggers'
import type { CheckTrigger, CheckTriggerStatus } from '@ramu/shared/types'
import { forgeProblemText } from '@ramu/shared/forgeScopes'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useLoadState } from '../runtime/useLoadState'
import { font, space } from '../theme'
import { Field } from './RoutineFields'
import { ListSkeleton } from './Skeleton'
import { Button, T, TextField, Toggle } from './ui'

/** The status of a "Check failed" routine's last look at CI, in a sentence or two. */
export function useCheckStatusLine(): (status: CheckTriggerStatus) => string {
  const say = useSay()
  return (status) => {
    const { text, values, then } = checkStatusText(status, forgeProblemText)
    return then ? `${say(text, values)} ${say(then)}` : say(text, values)
  }
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.s }}>
      <T style={{ flex: 1 }}>{label}</T>
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  )
}

export function CheckRuleFields({
  computerId,
  online,
  projectId,
  rule,
  onRule,
  status,
}: {
  computerId: string
  online: boolean
  projectId: string
  rule: CheckTrigger
  onRule: (rule: CheckTrigger) => void
  status?: CheckTriggerStatus
}) {
  const say = useSay()
  const store = useStore()
  const statusLine = useCheckStatusLine()
  const [repos, setRepos] = useState<{ key: string; list: CheckRepository[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const key = `${computerId}\n${projectId}`
  const read = useCallback(() => {
    if (!online) return
    setLoading(true)
    store
      .invoke(computerId, 'routines.checkRepos', projectId)
      .then(
        (list) => {
          setRepos({ key, list })
          setError(false)
        },
        () => setError(true),
      )
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the host and project; the store's invoke is a new function each render
  }, [key, online])
  useEffect(read, [read])
  const list = repos?.key === key ? repos.list : null
  const load = useLoadState({ hasData: list !== null, loading, offline: !online, error })
  const [branch, setBranch] = useState('')
  const [repoIndex, setRepoIndex] = useState(0)
  const entries = list ?? []
  const chosen = entries[repoIndex % Math.max(1, entries.length)]
  const full = rule.targets.length >= MAX_CHECK_TARGETS
  const addBranch = () => {
    const name = branch.trim()
    if (!name || !chosen) return
    onRule(toggleTarget(rule, entries, { repo: chosen.repo, branch: name }, true))
    setBranch('')
  }
  return (
    <Field label={say('Branches to watch')}>
      {load.skeleton ? <ListSkeleton rows={2} /> : null}
      {load.state === 'offline' ? (
        <T tone="text2">{say('Connect to this computer to choose its branches.')}</T>
      ) : load.state === 'error' ? (
        <View style={{ gap: space.xs }}>
          <T tone="text2" accessibilityRole="alert">
            {say('Couldn’t read this project’s repositories.')}
          </T>
          <Button kind="link" title={say('Try again')} onPress={read} style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : list && !list.length ? (
        <T size={font.control} tone="need" accessibilityRole="alert">
          {say(
            'This project has no repository on GitHub, GitLab, Bitbucket or Azure DevOps, so nothing can start this routine.',
          )}
        </T>
      ) : null}
      {entries.map((entry) => (
        <ToggleRow
          key={entry.repo}
          label={say('{repo} · default branch ({branch}) on {host}', {
            repo: entry.repo,
            branch: entry.defaultBranch ?? say('unknown'),
            host: CHECK_HOST_NAMES[entry.host],
          })}
          value={watchesBranch(rule, entry.repo, null)}
          onChange={(on) => onRule(toggleTarget(rule, entries, { repo: entry.repo, branch: null }, on))}
        />
      ))}
      {namedBranches(rule).map((target) => (
        <View
          key={`${target.repo}@${target.branch}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.s }}
        >
          <T style={{ flex: 1 }} numberOfLines={1}>{`${target.repo} · ${target.branch}`}</T>
          <Button
            kind="link"
            title={say('Remove')}
            accessibilityLabel={say('Stop watching {0}', { 0: `${target.repo} · ${target.branch}` })}
            onPress={() => onRule(toggleTarget(rule, entries, target, false))}
          />
        </View>
      ))}
      {entries.length > 0 ? (
        <>
          <ToggleRow
            label={say('Also the branches of my open pull requests')}
            value={rule.myPullRequests}
            onChange={(myPullRequests) => onRule({ ...rule, myPullRequests })}
          />
          {entries.length > 1 && chosen ? (
            <Button
              kind="link"
              title={say('Repository: {0}', { 0: chosen.repo })}
              accessibilityHint={say('Switches which repository the branch below is added to')}
              onPress={() => setRepoIndex((index) => (index + 1) % entries.length)}
              style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}
            />
          ) : null}
          <TextField
            value={branch}
            maxLength={250}
            disabled={full}
            placeholder={say('Another branch, such as release')}
            accessibilityLabel={say('Another branch to watch')}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setBranch}
            onSubmitEditing={addBranch}
          />
          <Button
            kind="secondary"
            title={say('Add branch')}
            disabled={full || !branch.trim()}
            onPress={addBranch}
            style={{ alignSelf: 'flex-start' }}
          />
          <T size={font.caption} tone="text2">
            {say(
              'Ramu reads CI every few minutes, less often while nothing changes. Runs that finished before you save never start a run, and a run no runner picked up is not a failure.',
            )}
          </T>
        </>
      ) : null}
      {status ? (
        <T size={font.caption} tone={status.state === 'watching' ? 'text2' : 'need'} accessibilityRole="text">
          {statusLine(status)}
        </T>
      ) : null}
    </Field>
  )
}
