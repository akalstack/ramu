import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { ChecksRerun, MergeWait } from '@ramu/shared/types'
import { MERGE_WITHOUT_REVIEW, mergeWaitLead, onHold } from '@ramu/shared/mergeWait'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { useHostChanges } from '../runtime/useHostChanges'
import { MergeHoldActions, MergeHoldLine } from './MergeHold'
import { confirmMergeWithoutReview, useMergeWithoutReview } from './MergeWithoutReview'
import { ActionError } from './Screen'
import { Button, Card, T } from './ui'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The merge the host holds for a pull request until its checks pass. A host from before this has none to hold. */
export function useMergeWait(computerId: string, taskId: string, repoId: string, url: string) {
  const store = useStore()
  const { invoke } = store
  const [found, setFound] = useState<{ holds: boolean; wait: MergeWait | null }>({ holds: false, wait: null })
  const read = useCallback(() => {
    if (!computerId || !taskId) return
    void invoke(computerId, 'forge.mergeWait', taskId, repoId, url).then(
      (wait) => setFound({ holds: true, wait }),
      () => {},
    )
  }, [invoke, computerId, taskId, repoId, url])
  useEffect(read, [read])
  useHostChanges(computerId, ['workspace:changed'], read)
  return {
    ...found,
    refresh: read,
    cancel: async () => {
      await invoke(computerId, 'forge.cancelMergeWait', taskId, repoId, url)
      read()
    },
    retry: async () => {
      if (!found.wait) return
      const { method, deleteBranch } = found.wait
      await invoke(computerId, 'forge.pullRequestAction', taskId, repoId, url, {
        kind: 'auto-merge',
        method,
        deleteBranch,
      })
      read()
    },
  }
}

/** Failed checks the host re-runs once their run ends, or why it stopped. A host from before this keeps none. */
export function useChecksRerun(computerId: string, taskId: string, repoId: string, url: string) {
  const { invoke } = useStore()
  const [rerun, setRerun] = useState<ChecksRerun | null>(null)
  const read = useCallback(() => {
    if (!computerId || !taskId) return
    void invoke(computerId, 'forge.checksRerun', taskId, repoId, url).then(setRerun, () => {})
  }, [invoke, computerId, taskId, repoId, url])
  useEffect(read, [read])
  useHostChanges(computerId, ['workspace:changed'], read)
  return {
    rerun,
    cancel: async () => {
      await invoke(computerId, 'forge.cancelChecksRerun', taskId, repoId, url)
      read()
    },
  }
}

export function MergeWaitNotice({
  wait,
  place,
  disabled,
  onChanged,
  onCancel,
  onRetry,
}: {
  wait: MergeWait
  place: { computerId: string; taskId: string; repoId: string }
  disabled: boolean
  /** A step was taken about what holds it. */
  onChanged: () => void
  onCancel: () => Promise<void>
  onRetry: () => Promise<void>
}) {
  const say = useSay()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const waiting = wait.state === 'waiting'
  const hold = onHold(wait)
  const missing = waiting ? wait.missingReview : undefined
  const mergeNow = useMergeWithoutReview(place.computerId, place.taskId, place.repoId, wait.url)
  if (hold)
    return (
      <Card style={{ padding: space.m, gap: space.s }}>
        <T size={font.cardTitle} weight="600" tone="need">
          {say('Merge on hold')}
        </T>
        <MergeHoldLine hold={hold} />
        {error ? <ActionError size={font.caption}>{say(error)}</ActionError> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          <Button
            size="sm"
            kind="ghost"
            title={say('Cancel merge')}
            disabled={busy || disabled}
            onPress={() => void run(onCancel)}
          />
          <MergeHoldActions wait={wait} hold={hold} {...place} onChanged={onChanged} onError={setError}>
            {(actions) =>
              actions.map((action) => (
                <Button
                  key={action.label}
                  size="sm"
                  kind={action.primary ? undefined : 'ghost'}
                  title={action.label}
                  disabled={busy || disabled || action.busy}
                  onPress={action.onPress}
                />
              ))
            }
          </MergeHoldActions>
        </View>
      </Card>
    )
  return (
    <Card style={{ padding: space.m, gap: space.s }}>
      <T size={font.cardTitle} weight="600">
        {waiting ? say(mergeWaitLead(wait)) : say('Not merged')}
      </T>
      <T size={font.caption} tone="text2">
        {say(wait.note.text, wait.note.values)}
        {waiting && !wait.by ? ` ${say('Keep this computer on until then.')}` : ''}
      </T>
      {missing?.refused ? (
        <T size={font.caption} tone="text2">
          {say(missing.refused)}
        </T>
      ) : null}
      {error ? <ActionError size={font.caption}>{say(error)}</ActionError> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <Button
          size="sm"
          kind="ghost"
          title={waiting ? say('Cancel merge') : say('Dismiss')}
          disabled={busy || disabled}
          onPress={() => void run(onCancel)}
        />
        {missing && !missing.refused ? (
          <Button
            size="sm"
            kind="secondary"
            title={say(MERGE_WITHOUT_REVIEW)}
            disabled={busy || disabled}
            onPress={() =>
              confirmMergeWithoutReview(say, missing, () => {
                // Refused, such as for new commits: what the card shows is read again too.
                void run(() => mergeNow(missing, wait.method, wait.deleteBranch).finally(onChanged))
              })
            }
          />
        ) : null}
        {!waiting && wait.retry !== false ? (
          <Button
            size="sm"
            title={say('Try again')}
            disabled={busy || disabled}
            style={{ flex: 1 }}
            onPress={() => void run(onRetry)}
          />
        ) : null}
      </View>
    </Card>
  )
}
