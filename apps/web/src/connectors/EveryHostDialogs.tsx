import { useId, useState } from 'react'
import { displayName } from '@ramu/shared/browseCatalog'
import { cannotTake, type CustomizeRow, type HostSetup } from '@ramu/shared/customizeList'
import { mcpAddressProblem, serverNameFromUrl } from '@ramu/shared/mcp'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import type { HostChoice } from '@/components/host-picker'
import { Field, FieldLabel } from '@/components/ui/field'
import { Dialog } from '../Menu'
import { t, useLanguage } from '../i18n'

/** Whether a change for a host that is away can wait for it. */
type CanWait = (host: HostChoice) => boolean

/** Why a host is not offered a change now: it is away with nowhere to keep it, or this device may not set it up. */
function refusal(host: HostChoice, setups: readonly HostSetup[], canWait: CanWait) {
  if (host.status !== 'connected') return canWait(host) ? null : t('Offline')
  const setup = setups.find((entry) => entry.hostId === host.id)
  return setup ? cannotTake({ kind: 'connector' }, setup, t) : t('Connecting…')
}

/** The hosts something is done on, all ticked; one it cannot be done on is unticked and says why. */
function HostTicks({
  hosts,
  setups,
  canWait,
  off,
  onToggle,
}: {
  hosts: readonly HostChoice[]
  setups: readonly HostSetup[]
  canWait: CanWait
  off: ReadonlySet<string>
  onToggle: (hostId: string) => void
}) {
  const id = useId()
  return (
    <ul aria-label={t('Hosts')} className="m-0 flex list-none flex-col gap-1.5 p-0">
      {hosts.map((host) => {
        const why = refusal(host, setups, canWait)
        const note = why ?? (host.status === 'connected' ? null : t('Offline. It is confirmed there when it is back.'))
        return (
          <li key={host.id}>
            <label htmlFor={`${id}-${host.id}`} className="flex min-w-0 items-start gap-2 text-control">
              <Checkbox
                id={`${id}-${host.id}`}
                className="mt-0.5"
                disabled={!!why}
                checked={!why && !off.has(host.id)}
                onCheckedChange={() => onToggle(host.id)}
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{host.name}</span>
                {note && <span className="text-caption text-muted-foreground">{note}</span>}
              </span>
            </label>
          </li>
        )
      })}
    </ul>
  )
}

/** A web server's name and address, and the hosts they are for: a new server, or a change to one several hosts have. */
export function ServerOnHosts({
  title,
  confirmLabel,
  initial,
  hosts,
  setups,
  canWait,
  onSave,
  onCancel,
}: {
  title: string
  confirmLabel: string
  initial?: { name: string; url: string }
  hosts: readonly HostChoice[]
  setups: readonly HostSetup[]
  canWait: CanWait
  onSave: (name: string, url: string, hostIds: string[]) => void
  onCancel: () => void
}) {
  useLanguage()
  const id = useId()
  const [name, setName] = useState(initial?.name ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const address = url.trim()
  // An address still being typed is not wrong yet, and one kept as it is was accepted before.
  const problem = URL.canParse(address) && address !== initial?.url ? mcpAddressProblem(address) : null
  const chosen = hosts.filter((host) => !refusal(host, setups, canWait) && !off.has(host.id)).map((host) => host.id)
  const called = name.trim() || serverNameFromUrl(address)
  return (
    <Dialog
      title={title}
      confirmLabel={confirmLabel}
      confirmDisabled={!called || !URL.canParse(address) || !!problem || !chosen.length}
      error={problem && t(problem)}
      onConfirm={() => onSave(called, address, chosen)}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <Field>
          <FieldLabel htmlFor={`${id}-url`}>{t('Address')}</FieldLabel>
          <Input
            id={`${id}-url`}
            value={url}
            placeholder="https://"
            autoComplete="off"
            onChange={(event) => setUrl(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>{t('Name')}</FieldLabel>
          <Input
            id={`${id}-name`}
            value={name}
            placeholder={serverNameFromUrl(address)}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <HostTicks
          hosts={hosts}
          setups={setups}
          canWait={canWait}
          off={off}
          onToggle={(hostId) =>
            setOff((current) => {
              const next = new Set(current)
              if (!next.delete(hostId)) next.add(hostId)
              return next
            })
          }
        />
        <p className="m-0 text-caption text-muted-foreground">
          {initial
            ? t('Each host keeps its own key and sign-in. At another site, both are deleted and asked for again.')
            : t('Each host connects by itself. To run a command or use a key, choose one host and add it there.')}
        </p>
      </div>
    </Dialog>
  )
}

/** The one question before an item goes from these hosts, naming each of them and what is deleted there. */
export function RemoveFromHosts({
  row,
  from,
  keeping,
  asked,
  away,
  onRemove,
  onCancel,
}: {
  row: CustomizeRow
  /** The names of the hosts it is removed from. */
  from: string[]
  /** The other hosts that have it, by name. */
  keeping: string[]
  /** Hosts that are away and asked once they are back, by name. */
  asked: string[]
  /** Hosts that cannot be asked at all, by name: what they have stays. */
  away: string[]
  onRemove: () => void
  onCancel: () => void
}) {
  useLanguage()
  return (
    <Dialog
      title={t('Remove {name}?', { name: row.title ?? displayName(row.name) })}
      confirmLabel={t('Remove')}
      danger
      onConfirm={onRemove}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-2 text-control">
        {from.length > 0 && <p className="m-0">{t('It is removed from: {0}.', { 0: from.join(', ') })}</p>}
        {asked.length > 0 && (
          <p className="m-0">
            {t('Not reachable now: {0}. Removing it is confirmed there when it is back.', { 0: asked.join(', ') })}
          </p>
        )}
        <p className="m-0">
          {from.length + asked.length > 1
            ? t('The keys and sign-ins saved for it are deleted on each of them.')
            : t('The keys and sign-ins saved for it there are deleted.')}
        </p>
        {keeping.length > 0 && (
          <p className="m-0 text-muted-foreground">{t('It stays on: {0}.', { 0: keeping.join(', ') })}</p>
        )}
        {away.length > 0 && (
          <p className="m-0 text-muted-foreground">
            {t('Not reachable now, so nothing changes there: {0}.', { 0: away.join(', ') })}
          </p>
        )}
      </div>
    </Dialog>
  )
}
