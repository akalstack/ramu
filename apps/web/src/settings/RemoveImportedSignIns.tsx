import { useEffect, useState } from 'react'
import type { BrowserImportedSite, BrowserProfileInfo } from '@ramu/shared/types/browser'
import { Button } from '@/components/desktop-button'
import { Dialog } from '../Menu'
import { formatLocale, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { VirtualList } from '../lib/VirtualList'
import { importApi, type BrowserImportScope } from './browserImportApi'

/**
 * Takes the websites an import copied into a profile out of it again, after naming every one. Shown only on a profile
 * that has some. Everything else in the profile stays signed in.
 */
export function RemoveImportedSignIns({
  hostId,
  scope,
  profile,
  disabled,
  onRemoved,
}: {
  hostId: string
  scope: BrowserImportScope
  profile: BrowserProfileInfo
  disabled: boolean
  onRemoved(): void
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  if (!profile.importedSites) return null
  return (
    <>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
        {t('Remove imported sign-ins')}
      </Button>
      {open && (
        <Confirm hostId={hostId} scope={scope} profile={profile} onRemoved={onRemoved} onClose={() => setOpen(false)} />
      )}
    </>
  )
}

function Confirm({
  hostId,
  scope,
  profile,
  onRemoved,
  onClose,
}: {
  hostId: string
  scope: BrowserImportScope
  profile: BrowserProfileInfo
  onRemoved(): void
  onClose(): void
}) {
  const [sites, setSites] = useState<BrowserImportedSite[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    importApi(scope, hostId)
      .websites(profile.id)
      .then(
        (list) => active && setSites(list),
        (reason) => active && setError(t(errorText(reason))),
      )
    return () => {
      active = false
    }
  }, [scope, hostId, profile.id])
  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await importApi(scope, hostId).remove(profile.id)
      onRemoved()
      onClose()
    } catch (reason) {
      setError(t(errorText(reason)))
      setBusy(false)
    }
  }
  const day = new Intl.DateTimeFormat(formatLocale(), { dateStyle: 'medium' })
  return (
    <Dialog
      title={t('Remove imported sign-ins from {0}?', { 0: profile.builtin ? t(profile.name) : profile.name })}
      confirmLabel={t('Remove')}
      confirmDisabled={!sites?.length}
      danger
      busy={busy}
      error={error}
      onConfirm={() => void remove()}
      onCancel={onClose}
    >
      <p>
        {t(
          'Removes the cookies of these websites from this profile. A website you signed in to again since the import is signed out too. Every other website stays as it is.',
        )}
      </p>
      {sites && (
        <VirtualList
          items={sites}
          rowHeight={24}
          itemKey={(site) => site.domain}
          overlay
          className="max-h-64"
          renderItem={(site) => (
            <span className="flex h-full items-center gap-2 text-control">
              <span className="min-w-0 flex-1 truncate text-foreground" title={site.domain}>
                {site.domain}
              </span>
              <span className="flex-none text-caption text-muted-foreground">{day.format(site.at)}</span>
            </span>
          )}
        />
      )}
    </Dialog>
  )
}
