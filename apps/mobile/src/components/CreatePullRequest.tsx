import { Spinner } from './Spinner'
import { useEffect, useState } from 'react'
import { Alert, TextInput, View } from 'react-native'
import type { PullRequestInput } from '@ramu/shared/types'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Card, Divider, Sheet, T, Toggle } from './ui'
import { PICKER_KINDS, PickerOptions, PickerRow, pickerText, usePullRequestCandidates } from './PullRequestPickers'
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
  const { c } = useTheme()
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
  const { candidates } = usePullRequestCandidates(open ? computerId : '', taskId, repoId, null)
  const offered = candidates ? { ...candidates, current: picks } : null
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setInput(null)
    setError(null)
    setPicks({ reviewers: [], assignees: [], labels: [], milestone: null })
    setPicking(null)
    store.invoke(computerId, 'forge.pullRequestDraft', taskId, repoId).then(
      (draft) => {
        if (!cancelled)
          setInput({
            title: draft.title,
            body: draft.body,
            base: draft.base,
            draft: false,
            ...(draft.branch ? { branch: draft.branch } : {}),
          })
      },
      (reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      },
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- drafts again each time the sheet opens
  }, [open, computerId, taskId, repoId])
  const create = async () => {
    if (!input || busy) return
    setBusy(true)
    setError(null)
    try {
      const status = await store.invoke(computerId, 'forge.createPullRequest', taskId, repoId, {
        ...input,
        ...(picks.reviewers.length ? { reviewers: picks.reviewers } : {}),
        ...(picks.assignees.length ? { assignees: picks.assignees } : {}),
        ...(picks.labels.length ? { labels: picks.labels } : {}),
        ...(picks.milestone ? { milestone: picks.milestone } : {}),
      })
      // The pull request is open either way; what the service refused can be set again from its page.
      if (status.setupError)
        Alert.alert(say('Pull request created'), say('The pull request is open, but: {0}', { 0: status.setupError }))
      onCreated()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  const field = {
    color: c.text,
    fontSize: font.body,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: c.raised2,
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
        />
      </Sheet>
    )
  return (
    <Sheet open={open} onClose={onClose} title={say('Create pull request')}>
      <View style={{ padding: space.l, gap: space.m }}>
        {!input && !error ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Spinner color={c.accent} />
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
              <View style={{ gap: space.xs }}>
                <T size={font.caption} tone="text2">
                  {say('New branch')}
                </T>
                <TextInput
                  editable={!busy}
                  value={input.branch}
                  maxLength={200}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(branch) => setInput({ ...input, branch })}
                  style={field}
                />
              </View>
            ) : null}
            <View style={{ gap: space.xs }}>
              <T size={font.caption} tone="text2">
                {say('Title')}
              </T>
              <TextInput
                editable={!busy}
                value={input.title}
                maxLength={500}
                onChangeText={(title) => setInput({ ...input, title })}
                style={field}
              />
            </View>
            <View style={{ gap: space.xs }}>
              <T size={font.caption} tone="text2">
                {say('Description')}
              </T>
              <TextInput
                editable={!busy}
                value={input.body}
                maxLength={100_000}
                multiline
                onChangeText={(body) => setInput({ ...input, body })}
                style={[field, { minHeight: 160, textAlignVertical: 'top' }]}
              />
            </View>
            {offered ? (
              <Card>
                {PICKER_KINDS.filter((kind) => offersPick(kind, offered)).map((kind, index) => (
                  <View key={kind}>
                    {index ? <Divider inset={space.l + 29} /> : null}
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
          disabled={busy || !input || !input.title.trim() || (input.branch !== undefined && !input.branch.trim())}
          onPress={() => void create()}
        />
      </View>
    </Sheet>
  )
}
