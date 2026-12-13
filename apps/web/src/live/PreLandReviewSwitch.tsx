import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { PRE_LAND_REVIEW_HELP, PRE_LAND_REVIEW_TITLE } from '@ramu/shared/landingReview'
import { Switch } from '@/components/ui/switch'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'

/**
 * The project's pre-land review, switched where a delivery shows: on its card. It reads and updates the same project
 * status the Deliver settings show, so both stay in step.
 */
export function PreLandReviewSwitch({ projectId }: { projectId: string }) {
  useLanguage()
  const host = useHost()
  const client = useQueryClient()
  const key = ipcQueryKeyOn(host.id, 'ship.project', projectId)
  const status = useQuery({
    queryKey: key,
    queryFn: () => host.invoke('ship.project', projectId),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const [busy, setBusy] = useState(false)
  // An older host has no review to switch.
  if (status.data?.preLandReview === undefined) return null
  return (
    // In a narrow chat pane it wraps onto its own line and its words wrap before the switch, so it stays in the card.
    <label
      className="ml-auto flex max-w-full min-w-0 items-center gap-1.5 text-caption text-muted-foreground"
      title={t(PRE_LAND_REVIEW_HELP)}
    >
      <span className="min-w-0">{t(PRE_LAND_REVIEW_TITLE)}</span>
      <Switch
        size="sm"
        aria-label={t(PRE_LAND_REVIEW_TITLE)}
        checked={status.data.preLandReview}
        disabled={busy}
        onCheckedChange={(on) => {
          setBusy(true)
          host
            .invoke('ship.setPreLandReview', projectId, on)
            .then((next) => client.setQueryData(key, next))
            .catch((error: unknown) => notifyError(errorText(error), t('Deliver')))
            .finally(() => setBusy(false))
        }}
      />
    </label>
  )
}
