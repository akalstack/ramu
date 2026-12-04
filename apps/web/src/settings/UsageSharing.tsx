import { useEffect, useState } from 'react'
import { Button } from '@/components/desktop-button'
import { DIALOG_SCROLLS, DialogScrollBody } from '@/components/dialog-scroll-body'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { notifyError } from '../chat/Notifications'
import { t } from '../i18n'
import type { invoke as hostInvoke } from '../ipc'
import { errorText } from '../lib/errors'

type Invoke = typeof hostInvoke

export const USAGE_SHARING_TITLE = 'Share anonymous usage to help improve Ramu'
export const USAGE_SHARING_HELP =
  'Once a day, sends which options and features are used, as counts and choices, to help improve Ramu. Never names, paths, prompts, code or your account.'

/** Whether the host's build can send usage at all; null until it answers. */
export function useUsageSharingAvailable(invoke: Invoke): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null)
  useEffect(() => {
    void invoke('telemetry.status').then(
      (status) => setAvailable(status.available),
      () => setAvailable(false),
    )
  }, [invoke])
  return available
}

/** "Show what's sent": the exact JSON the host's next send would post. */
export function UsageSharingPreview({ invoke }: { invoke: Invoke }) {
  const [preview, setPreview] = useState<string | null>(null)
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          void invoke('telemetry.preview')
            .then(setPreview)
            .catch((e) => notifyError(errorText(e)))
        }
      >
        {t('Show what’s sent')}
      </Button>
      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className={`${DIALOG_SCROLLS} sm:max-w-[600px]`}>
          <DialogHeader>
            <DialogTitle>{t('What’s sent')}</DialogTitle>
            <DialogDescription>
              {t(
                'The next daily send, exactly as it leaves this host. The ID is random, made for this install, and replaced if you turn sharing off and on again.',
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogScrollBody>
            <pre className="m-0 overflow-auto rounded-(--radius-m) bg-fill p-3 font-mono text-caption whitespace-pre select-text">
              {preview}
            </pre>
          </DialogScrollBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              {t('Close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
