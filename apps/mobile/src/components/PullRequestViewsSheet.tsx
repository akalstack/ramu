import { useEffect, useState } from 'react'
import { View } from 'react-native'
import {
  activePullRequestView,
  MAX_VIEW_NAME,
  parsePullRequestViews,
  type PullRequestSavedView,
  type PullRequestViewState,
} from '@ramu/shared/pullRequestViews'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { Button, Sheet, T, TextField } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { PickSheet } from './PickSheet'

/** A host's saved views, read once the list opens and kept current by every change made here. */
export function usePullRequestViews(computerId: string | null) {
  const store = useStore()
  const [views, setViews] = useState<PullRequestSavedView[]>([])
  useEffect(() => {
    if (!computerId) return setViews([])
    let live = true
    void store.invoke(computerId, 'forge.pullRequestViews').then(
      (value) => live && setViews(parsePullRequestViews(value)),
      () => {},
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
  }, [computerId])
  return { views, setViews }
}

/**
 * The Pull requests list's saved views on the phone, as on the desktop: pick one, save what the list shows now under a
 * name, rename or delete the one shown. They are kept on the host, so the desktop signed in to it has the same views.
 */
export function PullRequestViewsSheet({
  computerId,
  open,
  onClose,
  views,
  onViews,
  current,
  onApply,
}: {
  computerId: string
  open: boolean
  onClose: () => void
  views: PullRequestSavedView[]
  onViews: (views: PullRequestSavedView[]) => void
  current: PullRequestViewState
  onApply: (view: PullRequestSavedView) => void
}) {
  const say = useSay()
  const store = useStore()
  const active = activePullRequestView(views, current)
  const [naming, setNaming] = useState<'save' | 'rename' | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    setNaming(null)
    setError(null)
    onClose()
  }
  const change = async (work: () => Promise<PullRequestSavedView[]>) => {
    setBusy(true)
    setError(null)
    try {
      onViews(parsePullRequestViews(await work()))
      setNaming(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const submit = () => {
    if (!name.trim()) return
    const view = naming === 'rename' && active ? { ...active, name } : { ...current, name }
    void change(() => store.invoke(computerId, 'forge.savePullRequestView', view))
  }
  if (naming)
    return (
      <Sheet open={open} onClose={close} title={naming === 'rename' ? say('Rename view') : say('Save view')}>
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.xl, gap: space.m }}>
          {naming === 'save' ? (
            <T size={font.caption} tone="text2">
              {say(
                'Keeps the filter, repository, search, sort, grouping and drafts choice, for every device on this host.',
              )}
            </T>
          ) : null}
          <TextField
            value={name}
            onChangeText={setName}
            autoFocus
            maxLength={MAX_VIEW_NAME}
            placeholder={say('View name')}
            accessibilityLabel={say('View name')}
            returnKeyType="done"
            onSubmitEditing={submit}
          />
          {error ? (
            <T size={font.control} tone="bad">
              {error}
            </T>
          ) : null}
          <Button
            title={naming === 'rename' ? say('Rename') : say('Save')}
            busy={busy}
            disabled={!name.trim()}
            onPress={submit}
          />
        </View>
      </Sheet>
    )
  return (
    <PickSheet open={open} onClose={close} title={say('Saved views')}>
      {views.length ? (
        <SheetGroup>
          {views.map((view) => (
            <SheetOption
              key={view.id}
              title={view.name}
              selected={view.id === active?.id}
              onPress={() => {
                onApply(view)
                close()
              }}
            />
          ))}
        </SheetGroup>
      ) : null}
      <SheetGroup>
        <SheetOption
          title={say('Save current view…')}
          onPress={() => {
            setName('')
            setNaming('save')
          }}
        />
        {active ? (
          <SheetOption
            title={say('Rename “{0}”…', { 0: active.name })}
            onPress={() => {
              setName(active.name)
              setNaming('rename')
            }}
          />
        ) : null}
        {active ? (
          <SheetOption
            title={say('Delete “{0}”', { 0: active.name })}
            danger
            onPress={() => void change(() => store.invoke(computerId, 'forge.deletePullRequestView', active.id))}
          />
        ) : null}
      </SheetGroup>
      {error ? (
        <T size={font.control} tone="bad" style={{ paddingHorizontal: space.l, paddingBottom: space.l }}>
          {error}
        </T>
      ) : null}
    </PickSheet>
  )
}
