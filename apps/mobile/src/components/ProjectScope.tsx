import { useState } from 'react'
import { View } from 'react-native'
import {
  projectEditNotes,
  projectRuleRows,
  projectSettingRows,
  type ProjectSettingEdit,
} from '@ramu/shared/projectConfigEdit'
import type { ProjectEditPreview, ShipProjectStatus } from '@ramu/shared/types/ship'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, radius, space, useTheme } from '../theme'
import { Button, Chip, T } from './ui'

/**
 * The Project scope of a project's delivery settings on the phone: what each repository's `ramu.json` sets for the whole
 * team. A change is shown as a diff first, written to the project's checkout on confirm, and never committed or pushed.
 */
export function ProjectScope({
  hostId,
  projectId,
  status,
  disabled,
  viewOnly,
  onSaved,
}: {
  hostId: string
  projectId: string
  status: ShipProjectStatus
  disabled: boolean
  viewOnly: boolean
  onSaved: (status: ShipProjectStatus) => void
}) {
  const store = useStore()
  const say = useSay()
  const { c } = useTheme()
  const repositories = status.project ?? []
  const [repoId, setRepoId] = useState(repositories[0]?.repoId ?? '')
  const [pending, setPending] = useState<{ edit: ProjectSettingEdit; preview: ProjectEditPreview } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const repository = repositories.find((entry) => entry.repoId === repoId) ?? repositories[0]
  if (!repository) return null
  const locked = busy || disabled || !!repository.error
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  const preview = (edit: ProjectSettingEdit) =>
    run(async () =>
      setPending({
        edit,
        preview: await store.invoke(hostId, 'ship.previewProjectEdit', projectId, repository.repoId, edit),
      }),
    )
  const save = () =>
    pending &&
    run(async () => {
      const { edit, preview } = pending
      onSaved(await store.invoke(hostId, 'ship.applyProjectEdit', projectId, preview.repoId, edit, preview.before))
      setPending(null)
    })
  const failure = error ? <T tone="bad">{error}</T> : null
  // The confirmation takes the rows' place, so the change and its diff are all there is to read.
  if (pending)
    return (
      <View style={{ gap: space.s }} accessibilityViewIsModal>
        <T size={font.control} weight="600">
          {say('Change the project’s ramu.json?')}
        </T>
        {projectEditNotes(pending.preview, say).map((note) => (
          <T key={note} size={font.caption} tone="text2">
            {note}
          </T>
        ))}
        <View
          style={{ backgroundColor: c.fill, borderRadius: radius.s, padding: space.s }}
          accessibilityLabel={say('Change to {0}', { 0: pending.preview.file })}
        >
          {pending.preview.diff.split('\n').map((line, index) => (
            <T
              key={index}
              size={font.caption}
              mono
              tone={line.startsWith('+') ? 'ok' : line.startsWith('-') ? 'bad' : 'text3'}
            >
              {line}
            </T>
          ))}
        </View>
        {failure}
        <Button title={say('Save to {0}', { 0: pending.preview.file })} disabled={busy || disabled} onPress={save} />
        <Button
          kind="ghost"
          title={say('Cancel')}
          disabled={busy}
          onPress={() => {
            setError(null)
            setPending(null)
          }}
        />
      </View>
    )
  return (
    <View style={{ gap: space.s }}>
      <T size={font.caption} tone="text2">
        {say('Shared with your team in ramu.json. What is set here overrides everyone’s own choice.')}{' '}
        {say('It can turn a permission off for everyone, never on.')}
      </T>
      {repositories.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} accessibilityLabel={say('Repository')}>
          {repositories.map((entry) => (
            <Chip
              key={entry.repoId}
              small
              label={entry.repo}
              selected={entry.repoId === repository.repoId}
              onPress={() => {
                setError(null)
                setRepoId(entry.repoId)
              }}
            />
          ))}
        </View>
      ) : null}
      {repository.error ? (
        <T tone="bad">
          {repository.file}: {say(repository.error)}
          {repository.errorDetail ? ` (${repository.errorDetail})` : ''}
        </T>
      ) : null}
      {!repository.error && !repository.exists ? (
        <T size={font.caption} tone="text2">
          {say('This repository has no ramu.json yet. Setting a value creates it.')}
        </T>
      ) : null}
      {viewOnly ? (
        <T size={font.caption} tone="text2">
          {say('View-only access can’t change the project’s ramu.json.')}
        </T>
      ) : null}
      {repository.error
        ? null
        : projectSettingRows(repository, say).map((row) => (
            <View key={row.key} style={{ gap: space.xs }}>
              <T size={font.caption} tone="text2">
                {row.title}
                {row.set ? '' : ` · ${say('Not set')}`}
              </T>
              <View
                style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}
                accessibilityLabel={row.title}
                pointerEvents={locked ? 'none' : 'auto'}
              >
                {row.choices.map((choice) => (
                  <Chip
                    key={choice.id}
                    small
                    label={choice.label}
                    selected={choice.id === row.value}
                    onPress={() => {
                      if (!locked && choice.id !== row.value) void preview({ key: row.key, value: choice.value })
                    }}
                  />
                ))}
              </View>
              {row.set ? (
                <Button
                  kind="ghost"
                  size="sm"
                  title={say('Remove from project')}
                  disabled={locked}
                  onPress={() => void preview({ key: row.key, value: null })}
                />
              ) : null}
              {row.pending ? (
                <T size={font.caption} tone="need">
                  {row.pending}
                </T>
              ) : null}
            </View>
          ))}
      {status.repository
        ? projectRuleRows(status.repository, say).map((rule) => (
            <View key={rule.key}>
              <T size={font.caption} tone="text2">
                {rule.title}
              </T>
              <T size={font.caption}>{rule.value}</T>
            </View>
          ))
        : null}
      {failure}
    </View>
  )
}
