import { useState } from 'react'
import { applyAsked } from '@ramu/shared/customizeActions'
import type { AskedChange } from '@ramu/shared/awayChanges'
import type { CustomizeKind } from '@ramu/shared/customizeList'
import { displayName } from '@ramu/shared/browseCatalog'
import { Button } from '@/components/desktop-button'
import { LoadingIcon } from '@/components/loading-icon'
import { t, useLanguage } from '../i18n'
import { invokerFor } from '../ipc'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { SectionTitle } from './parts'
import { useToolSync } from './toolSync'

/** What is asked, in the words of the person it is asked of. */
function askedText({ want, from }: AskedChange) {
  if (want.do !== 'change') return t('Asked from {0}: remove it here, with its saved keys and sign-ins.', { 0: from })
  if (want.edit) return t('Asked from {0}: change it to {1}, {2}.', { 0: from, 1: want.edit.name, 2: want.edit.url })
  return want.on ? t('Asked from {0}: turn it on.', { 0: from }) : t('Asked from {0}: turn it off.', { 0: from })
}
const actionText = ({ want }: AskedChange) =>
  want.do !== 'change' ? t('Remove here') : want.edit ? t('Change') : want.on ? t('Turn on') : t('Turn off')

/**
 * Changes asked from another host while this one was away. Each is made only when someone here agrees; one whose item
 * changed here in the meantime shows both versions to choose between.
 */
export function AskedChanges({ kind }: { kind: CustomizeKind }) {
  useLanguage()
  const { id: hostId } = useHost()
  const { status, reload } = useToolSync()
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null)
  const asked = (status?.asked ?? []).filter((change) => change.kind === kind)
  if (!asked.length) return null
  const answer = async (change: AskedChange, agreed: boolean) => {
    setBusy(change.id)
    setFailed(null)
    try {
      const call = invokerFor(hostId)
      if (agreed) await applyAsked(call, change)
      else await call('toolSync.answered', change.id)
    } catch (error) {
      setFailed({ id: change.id, text: errorText(error) })
    } finally {
      setBusy(null)
      reload()
    }
  }
  return (
    <section aria-label={t('Asked while this host was away')} className="mb-4 flex min-w-0 flex-col">
      <SectionTitle
        title={t('Asked while this host was away')}
        count={asked.length}
        help={t('Nothing changes here until you choose.')}
      />
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {asked.map((change) => (
          <li key={change.id} className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="flex min-w-48 flex-1 flex-col gap-0.5">
              <span className="truncate text-control text-foreground">{change.title ?? displayName(change.name)}</span>
              <span className="text-caption text-(--text-3) [overflow-wrap:anywhere]">{askedText(change)}</span>
              {change.changed && (
                <span className="text-caption text-foreground [overflow-wrap:anywhere]">
                  {change.here && change.here !== change.shown
                    ? t('It is different here now: {0}. It was asked for: {1}.', { 0: change.here, 1: change.shown })
                    : t('It is different here now than when this was asked.')}
                </span>
              )}
              {failed?.id === change.id && (
                <span role="alert" className="text-caption text-bad [overflow-wrap:anywhere]">
                  {failed.text}
                </span>
              )}
            </div>
            <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void answer(change, true)}>
              {busy === change.id && <LoadingIcon />}
              {actionText(change)}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void answer(change, false)}>
              {t('Keep as it is')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
