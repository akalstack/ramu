import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  activePullRequestView,
  MAX_VIEW_NAME,
  parsePullRequestViews,
  type PullRequestSavedView,
  type PullRequestViewState,
} from '@ramu/shared/pullRequestViews'
import { Bookmark, BookmarkCheck } from '@/icons'
import { Input } from '@/components/desktop-input'
import { TOOLBAR_CONTROL_CLASS } from '@/components/button-classes'
import { FILTER_CHOSEN } from '@/components/page-header'
import { cn } from 'cn'
import { afterMenuCloses, Dialog, Menu, type MenuEntry } from '../Menu'
import { t } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { queryInvokerFor } from './hostQuery'

type Naming = { kind: 'save' } | { kind: 'rename'; view: PullRequestSavedView }

/**
 * The Pull requests list's saved views, picked from its header: save what the list shows now under a name, switch to a
 * saved one, rename or delete it. They are kept on the host, so the phone signed in to it has the same views.
 */
export function PullRequestViewsMenu({
  hostId,
  current,
  onApply,
}: {
  /** The host whose views these are. */
  hostId: string
  current: PullRequestViewState
  onApply: (view: PullRequestSavedView) => void
}) {
  const call = queryInvokerFor(hostId)
  const queryClient = useQueryClient()
  const key = ipcQueryKeyOn(hostId, 'forge.pullRequestViews')
  const views = useQuery({
    queryKey: key,
    queryFn: () => call('forge.pullRequestViews'),
    // An older host may still hold a filter this version no longer has.
    select: parsePullRequestViews,
    refetchOnWindowFocus: true,
  })
  const [naming, setNaming] = useState<Naming | null>(null)
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<PullRequestSavedView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const list = views.data ?? []
  const active = activePullRequestView(list, current)
  const change = async (work: () => Promise<PullRequestSavedView[]>) => {
    setBusy(true)
    setError(null)
    try {
      queryClient.setQueryData(key, await work())
      setNaming(null)
      setDeleting(null)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const startNaming = (next: Naming) => {
    setName(next.kind === 'rename' ? next.view.name : '')
    setError(null)
    afterMenuCloses(() => setNaming(next))
  }
  const items: MenuEntry[] = [
    ...list.map((view): MenuEntry => ({
      key: view.id,
      label: view.name,
      selected: view.id === active?.id,
      onSelect: () => onApply(view),
    })),
    ...(list.length ? [{ key: 'sep', separator: true as const }] : []),
    { key: 'save', label: t('Save current view…'), onSelect: () => startNaming({ kind: 'save' }) },
    ...(active
      ? [
          {
            key: 'rename',
            label: t('Rename “{0}”…', { '0': active.name }),
            onSelect: () => startNaming({ kind: 'rename', view: active }),
          },
          {
            key: 'delete',
            label: t('Delete “{0}”', { '0': active.name }),
            danger: true,
            onSelect: () => {
              setError(null)
              afterMenuCloses(() => setDeleting(active))
            },
          },
        ]
      : []),
  ]
  const confirmName = () => {
    if (!naming || !name.trim()) return
    const view = naming.kind === 'rename' ? { ...naming.view, name } : { ...current, name }
    void change(() => call('forge.savePullRequestView', view))
  }
  return (
    <>
      <Menu
        standard
        label={t('Saved views')}
        className={cn(TOOLBAR_CONTROL_CLASS, 'max-w-60 min-w-7 shrink', active && FILTER_CHOSEN)}
        icon={
          <>
            {active ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
            <span className="truncate">{active ? active.name : t('Views')}</span>
          </>
        }
        items={items}
      />
      {naming && (
        <Dialog
          title={naming.kind === 'rename' ? t('Rename view') : t('Save view')}
          confirmLabel={naming.kind === 'rename' ? t('Rename') : t('Save')}
          confirmDisabled={!name.trim()}
          busy={busy}
          error={error}
          onConfirm={confirmName}
          onCancel={() => setNaming(null)}
        >
          <Input
            autoFocus
            value={name}
            maxLength={MAX_VIEW_NAME}
            aria-label={t('View name')}
            placeholder={t('View name')}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                confirmName()
              }
            }}
          />
          {naming.kind === 'save' && (
            <p className="m-0 text-caption text-muted-foreground">
              {t(
                'Keeps the filter, repository, search, sort, grouping and drafts choice, for every device on this host.',
              )}
            </p>
          )}
        </Dialog>
      )}
      {deleting && (
        <Dialog
          title={t('Delete “{0}”?', { '0': deleting.name })}
          confirmLabel={t('Delete')}
          danger
          busy={busy}
          error={error}
          onConfirm={() => void change(() => call('forge.deletePullRequestView', deleting.id))}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  )
}
