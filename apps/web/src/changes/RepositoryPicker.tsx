import { t } from '../i18n'
import { Dropdown } from '../Menu'
import type { CheckoutChanges } from './useCheckoutChanges'

/** Which repository's changes are shown, in a thread with several; the file column and the Changes tab share it. */
export function RepositoryPicker({ changes, className }: { changes: CheckoutChanges; className?: string }) {
  const { bindings, binding, statuses, choose } = changes
  if (!binding) return null
  const count = (repoId: string) =>
    new Set(statuses.find((entry) => entry.repoId === repoId)?.status.entries.map((entry) => entry.path)).size
  return (
    <Dropdown
      label={t('Switch repository')}
      className={`w-auto! bg-transparent! px-2 text-control text-muted-foreground hover:bg-hover! ${className ?? ''}`}
      value={binding.repoId}
      onChange={(repoId) => choose({ repoId })}
      options={bindings.map((b) => ({
        value: b.repoId,
        label: count(b.repoId) ? `${b.repoName} · ${count(b.repoId)}` : b.repoName,
      }))}
    />
  )
}
