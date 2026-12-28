import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { RepositoryFolderPlan } from '@ramu/shared/workspace/repositoryRename'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { NameForm } from './NameForm'
import { ActionError } from './Screen'
import { ToggleRow } from './SettingRows'
import { T } from './ui'

/** Renames a repository, and its folder on the host too when the person turns that on: it always starts off. */
export function RenameRepositoryForm({
  computerId,
  projectId,
  name,
  disabled,
  check,
  onDone,
  onCancel,
}: {
  computerId: string
  projectId: string
  name: string
  disabled: boolean
  /** Throws where the host cannot take a change right now. */
  check: () => void
  onDone: () => void
  onCancel: () => void
}) {
  const say = useSay()
  const store = useStore()
  const { invoke } = store
  const [draft, setDraft] = useState(name)
  const [folder, setFolder] = useState(false)
  const [read, setRead] = useState<{ name: string; plan: RepositoryFolderPlan } | null>(null)
  const asked = draft.trim()
  useEffect(() => {
    if (!asked || disabled) return
    let current = true
    const timer = setTimeout(() => {
      // A host from before folder renames has no answer, so its form changes the name alone.
      invoke(computerId, 'projects.folderRename', projectId, asked).then(
        (plan) => current && setRead({ name: asked, plan }),
        () => {},
      )
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [asked, computerId, disabled, invoke, projectId])
  const plan = read?.plan
  const settled = read?.name === asked
  const moves = folder && !!plan && settled && plan.from !== plan.to
  return (
    <NameForm
      current={name}
      label={say('Repository name')}
      placeholder={say('Repository name')}
      disabled={disabled}
      onDraft={setDraft}
      allowSame={moves}
      blocked={folder && (!settled || !!plan?.problem)}
      onSave={async (next) => {
        check()
        if (moves) await invoke(computerId, 'projects.rename', projectId, next, { folder: true })
        else await invoke(computerId, 'projects.rename', projectId, next)
        await store.refresh(computerId)
        onDone()
      }}
      onCancel={onCancel}
    >
      {plan ? (
        <View style={{ gap: space.s }}>
          <ToggleRow title={say('Also rename the folder')} value={folder} disabled={disabled} onChange={setFolder} />
          {folder ? (
            <T size={font.caption} tone="text2">
              {plan.from} → {plan.to}
            </T>
          ) : null}
          {folder && settled && plan.problem ? (
            <ActionError size={font.caption}>{say(plan.problem.text, plan.problem.values)}</ActionError>
          ) : folder ? (
            <T size={font.caption} tone="text2">
              {say(
                'Threads, worktrees and terminals follow. The repository online and its remotes stay as they are. Editors and terminals outside Ramu need the new path.',
              )}
            </T>
          ) : null}
        </View>
      ) : null}
    </NameForm>
  )
}
