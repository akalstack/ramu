import { useContext, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { freedSummary, storageDisks, type StorageSnapshot } from '@ramu/shared/storage'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/dialog'
import { OlderRamuNote } from '@/components/older-ramu-note'
import { FreeUpSpace } from '../chat/FreeUpSpace'
import { storageQuery } from '../chat/StorageSection'
import { ownHostId } from '../hosts'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText, isOlderServiceError } from '../lib/errors'
import { SettingsScopeContext } from './SettingsScope'

/** Free up space in a dialog: what would go and what it frees, removed on one confirm. */
export function CleanUpNow() {
  const hostId = useContext(SettingsScopeContext)?.primaryId ?? ownHostId()
  const [open, setOpen] = useState(false)
  const [freed, setFreed] = useState('')
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          setFreed('')
          setOpen(true)
        }}
      >
        {t('Review…')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{t('Clean up now')}</DialogTitle>
          </DialogHeader>
          {freed ? (
            <p role="status" className="m-0 text-control text-muted-foreground">
              {freed}
            </p>
          ) : (
            <Preview hostId={hostId} onClose={() => setOpen(false)} onFreed={setFreed} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * The host's last figures at once, measured again behind them when old. A host that never measured shows Measuring…;
 * an older one, which removes without checking each item again, is measured first.
 */
function Preview({
  hostId,
  onClose,
  onFreed,
}: {
  hostId: string
  onClose: () => void
  onFreed: (summary: string) => void
}) {
  useLanguage()
  const query = useQuery(storageQuery(hostId))
  const older = !!query.data && !query.data.checksOnFree
  const remeasured = useQuery({
    queryKey: ['storage', hostId, 'measure'],
    queryFn: () => invokeOn(hostId, 'storage.measure') as Promise<StorageSnapshot>,
    enabled: older,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  })
  const data = older ? remeasured.data : query.data?.measuredAt ? query.data : undefined
  const error = older ? remeasured.error : query.error
  const problem = error && (
    <p role="status" className="m-0 text-control text-muted-foreground">
      {errorText(error)}
    </p>
  )
  if (!data) {
    if (!error) return <LoadingLine label={t('Measuring…')} />
    return isOlderServiceError(error) ? <OlderRamuNote hostId={hostId} /> : problem
  }
  return (
    <>
      {/* One line that changes in place, so the list below does not move when the measurement ends. */}
      {problem || (
        <p role="status" className="m-0 text-caption text-(--text-3)">
          {data.measuring && !older ? t('Measuring again…') : t('Up to date')}
        </p>
      )}
      <FreeUpSpace
        hostId={hostId}
        items={data.items}
        disks={storageDisks(data)}
        checksOnFree={data.checksOnFree}
        onClose={onClose}
        onFreed={(result) => onFreed(freedSummary(result, t))}
      />
    </>
  )
}
