import { useContext, useState } from 'react'
import { memorySize } from '@ramu/shared/resources'
import type { StorageSnapshot } from '@ramu/shared/storage'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FreeUpSpace } from '../chat/StorageSection'
import { ownHostId } from '../hosts'
import { t } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { SettingsScopeContext } from './SettingsScope'

/** Measures the host again, then shows Free up space: what would go and what it frees, removed on one confirm. */
export function CleanUpNow() {
  const hostId = useContext(SettingsScopeContext)?.primaryId ?? ownHostId()
  const [open, setOpen] = useState(false)
  const [snapshot, setSnapshot] = useState<StorageSnapshot | null>(null)
  const [message, setMessage] = useState('')
  const show = () => {
    setOpen(true)
    setSnapshot(null)
    setMessage('')
    void (invokeOn(hostId, 'storage.measure') as Promise<StorageSnapshot>).then(setSnapshot, (error: unknown) =>
      setMessage(errorText(error)),
    )
  }
  return (
    <>
      <Button size="sm" variant="secondary" onClick={show}>
        {t('Review…')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle>{t('Clean up now')}</DialogTitle>
          </DialogHeader>
          {message ? (
            <p role="status" className="m-0 text-control text-muted-foreground">
              {message}
            </p>
          ) : snapshot ? (
            <FreeUpSpace
              hostId={hostId}
              items={snapshot.items}
              onClose={() => setOpen(false)}
              onFreed={(result) => setMessage(t('Freed {0}', { 0: memorySize(result.freedBytes) }))}
            />
          ) : (
            <LoadingLine label={t('Measuring…')} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
