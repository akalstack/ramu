import { Spinner } from './Spinner'
import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import type { PullRequestInput } from '@ramu/shared/types'
import { creationFor, dialogInput } from '@ramu/shared/pullRequestCreation'
import { isUnknownMethodError } from '@ramu/shared/chat/bulkModelChange'
import { followCreation } from '../runtime/followPullRequestCreation'
import { plainErrorText } from '../runtime/plainError'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card, Divider, Sheet, T, TextField, Toggle } from './ui'
import {
  PICKER_KINDS,
  PickerOptions,
  PickerRow,
  pickerText,
  usePullRequestCandidates,
  PICKER_ROW_DIVIDER,
} from './PullRequestPickers'
import { currentPick, offersPick, type PullRequestPickerKind } from '@ramu/shared/pullRequestPickers'

/**
 * Opens a pull request from the phone, as the desktop's Create pull request does: the title and description are drafted
 * from the branch's commits (closing the issue its thread started from) and stay editable before anything is pushed.
 * Confirming publishes the branch if it is not on the remote yet, or moves commits on the base branch to a new one.
 */
export function CreatePullRequest({
  computerId,
  taskId,
  repoId,
  open,
  onClose,
  onCreated,
}: {
  computerId: string
  taskId: string
  repoId: string
  open: boolean
  onClose(): void
  onCreated(): void
}) {
  const store = useStore()
  const say = useSay()
  const [input, setInput] = useState<PullRequestInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // What the pull request asks for once open; each field is picked one level down in this same sheet.
  const [picks, setPicks] = useState<{
    reviewers: string[]
    assignees: string[]
    labels: string[]
    milestone: string | null
  }>({ reviewers: [], assignees: [], labels: [], milestone: null })
  const [picking, setPicking] = useState<PullRequestPickerKind | null>(null)
  const [query, setQuery] = useState('')
  const { candidates, read } = usePullRequestCandidates(open ? computerId : '', taskId, repoId, null)
  const offered = candidates ? { ...candidates, current: picks } : null
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setInput(null)
    setError(null)
    setPicks({ reviewers: [], assignees: [], labels: [], milestone: null })
    setPicking(null)
    // What a failed try was asked with comes back, from this phone or any other device, so nothing typed is lost.
    const kept = store.invoke(computerId, 'forge.pullRequestCreations').then(
      (creations) => {
        const found = creationFor(creations, taskId, repoId)
        return found?.state === 'failed' ? found.input : undefined
      },
      () => undefined,
    )
    const restore = (input: PullRequestInput, typed: PullRequestInput | undefined) => {
      setInput(input)
      setPicks({
        reviewers: typed?.reviewers ?? [],
        assignees: typed?.assignees ?? [],
        labels: typed?.labels ?? [],
        milestone: typed?.milestone ?? null,
      })
    }
    void Promise.all([store.invoke(computerId, 'forge.pullRequestDraft', taskId, repoId), kept]).then(
      ([draft, typed]) => {
        if (!cancelled) restore(dialogInput(draft, typed), typed)
      },
      async (reason: unknown) => {
        const typed = await kept
        if (cancelled) return
        if (typed) restore(typed, typed)
        setError(plainErrorText(reason instanceof Error ? reason.message : String(reason), say))
      },
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- drafts again each time the sheet opens
  }, [open, computerId, taskId, repoId])
  const failure = (reason: unknown) => plainErrorText(reason instanceof Error ? reason.message : String(reason), say)
  // The host answers at once and goes on by itself, so the sheet closes and the phone is free.
  const create = async () => {
    if (!input || busy) return
    setBusy(true)
    setError(null)
    const request: PullRequestInput = {
      title: input.title,
      body: input.body,
      base: input.base,
      draft: input.draft,
      ...(input.branch !== undefined ? { branch: input.branch } : {}),
      ...(input.head ? { head: input.head } : {}),
      ...(input.from ? { from: input.from } : {}),
      ...(picks.reviewers.length ? { reviewers: picks.reviewers } : {}),
      ...(picks.assignees.length ? { assignees: picks.assignees } : {}),
      ...(picks.labels.length ? { labels: picks.labels } : {}),
      ...(picks.milestone ? { milestone: picks.milestone } : {}),
    }
    try {
      try {
        const creation = await store.invoke(computerId, 'forge.startPullRequest', taskId, repoId, request)
        followCreation(store, computerId, creation.id, say)
      } catch (reason) {
        if (!isUnknownMethodError(reason)) throw reason
        // A host from before it could go on by itself: the sheet stays until the pull request is open.
        const status = await store.invoke(computerId, 'forge.createPullRequest', taskId, repoId, request)
        if (status.setupError)
          Alert.alert(say('Pull request created'), say('The pull request is open, but: {0}', { 0: status.setupError }))
      }
      onCreated()
    } catch (reason) {
      setError(failure(reason))
    } finally {
      setBusy(false)
    }
  }
  if (picking && offered)
    return (
      <Sheet
        open={open}
        onClose={onClose}
        onBack={() => {
          setPicking(null)
          setQuery('')
        }}
        title={say(pickerText(picking).title)}
        search={{ value: query, onChangeText: setQuery, placeholder: say(pickerText(picking).search) }}
      >
        <PickerOptions
          source={{ computerId, taskId, repoId, url: null }}
          kind={picking}
          candidates={offered}
          chosen={currentPick(picking, offered)}
          query={query}
          onChange={(next) =>
            setPicks((current) =>
              picking === 'milestone' ? { ...current, milestone: next[0] ?? null } : { ...current, [picking]: next },
            )
          }
          onPicked={() => setPicking(null)}
          onRetry={() => read(true)}
        />
      </Sheet>
    )
  return (
    <Sheet open={open} onClose={onClose} title={say('Create pull request')}>
      <View style={{ padding: space.l, gap: space.m }}>
        {!input && !error ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Spinner />
            <T tone="text2">{say('Writing the title and description from your commits…')}</T>
          </View>
        ) : null}
        {input ? (
          <>
            <T size={font.caption} tone="text2">
              {input.branch !== undefined
                ? say(
                    'Into {0}. Your commits move to a new branch, which is published first. {0} itself is not changed.',
                    {
                      0: input.base,
                    },
                  )
                : say('Into {0}. The branch is published first if it is not on the remote yet.', { 0: input.base })}
            </T>
            {input.branch !== undefined ? (
              <TextField
                label={say('New branch')}
                disabled={busy}
                value={input.branch}
                maxLength={200}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={(branch) => setInput({ ...input, branch })}
              />
            ) : null}
            <TextField
              label={say('Title')}
              disabled={busy}
              value={input.title}
              maxLength={500}
              onChangeText={(title) => setInput({ ...input, title })}
            />
            <TextField
              label={say('Description')}
              disabled={busy}
              value={input.body}
              maxLength={100_000}
              multiline
              onChangeText={(body) => setInput({ ...input, body })}
              style={{ minHeight: 160 }}
            />
            {offered ? (
              <Card>
                {PICKER_KINDS.filter((kind) => offersPick(kind, offered)).map((kind, index) => (
                  <View key={kind}>
                    {index ? <Divider {...PICKER_ROW_DIVIDER} /> : null}
                    <PickerRow
                      computerId={computerId}
                      kind={kind}
                      candidates={offered}
                      disabled={busy}
                      onPress={() => setPicking(kind)}
                    />
                  </View>
                ))}
              </Card>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <T style={{ flex: 1 }}>{say('Open as draft')}</T>
              <Toggle
                accessibilityLabel={say('Open as draft')}
                value={input.draft}
                disabled={busy}
                onValueChange={(draft) => setInput({ ...input, draft })}
              />
            </View>
          </>
        ) : null}
        {error ? <T tone="bad">{error}</T> : null}
        <Button
          title={busy ? say('Creating…') : say('Create pull request')}
          disabled={
            busy ||
            !input ||
            !input.title.trim() ||
            (input.branch !== undefined && (!input.branch.trim() || input.branch.trim() === input.base))
          }
          onPress={() => void create()}
        />
      </View>
    </Sheet>
  )
}
