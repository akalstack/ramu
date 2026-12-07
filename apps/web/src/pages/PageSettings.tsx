import { useEffect, useState } from 'react'
import type {
  ArtifactAccount,
  ArtifactCapability,
  ArtifactGrants,
  ArtifactInfo,
  ArtifactRun,
  ArtifactShare,
  ArtifactUsage,
} from '@ramu/shared/artifacts'
import { artifactLink, declaredCapabilities } from '@ramu/shared/artifacts'
import { Button } from '../components/desktop-button'
import { Checkbox } from '../components/desktop-checkbox'
import { Input } from '../components/desktop-input'
import { GHOST_TEXT_BUTTON_CLASS } from '../components/button-classes'
import { Dialog, timeAgo } from '../Menu'
import { PublicPageSection } from './PublicPageSection'
import { saveFile } from './ArtifactKindMark'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { notifyError } from '../chat/Notifications'

/** What a capability does, in the words the grant sheet and settings use. */
export function capabilityLine(name: ArtifactCapability, page: Pick<ArtifactInfo, 'capabilities'>): string {
  const c = page.capabilities
  switch (name) {
    case 'records':
      return t('Keeps records on this host: {list}', { list: Object.keys(c.records ?? {}).join(', ') })
    case 'ai':
      return t('Uses a model on this host: {purpose}. The model sees only what the artifact sends it.', {
        purpose: c.ai?.purpose ?? '',
      })
    case 'camera':
      return t('Uses photos you choose: {purpose}', { purpose: c.camera?.purpose ?? '' })
    case 'notify':
      return t('Sends notifications: {purpose}. Their text reaches your phone through its push service.', {
        purpose: c.notify?.purpose ?? '',
      })
    case 'folder':
      return t('Reads one project folder: {path}', { path: c.folder?.path ?? '' })
    case 'ramu':
      return t('Reads what you see in Ramu, read-only: {purpose}', { purpose: c.ramu?.purpose ?? '' })
    case 'services':
      return t('Reads {services} with your plugins’ credentials in Settings, read-only: {purpose}', {
        services: (c.services?.services ?? []).join(', '),
        purpose: c.services?.purpose ?? '',
      })
    case 'mail':
      return t(
        'Reads your mail, read-only: {purpose}. It sees senders, subjects and snippets, and a message’s text when it opens one; it never sends.',
        { purpose: c.mail?.purpose ?? '' },
      )
    case 'calendar':
      return t('Reads your calendar events, read-only: {purpose}', { purpose: c.calendar?.purpose ?? '' })
  }
}

/** The Google and Microsoft accounts a page that reads mail or calendar may be allowed, from its host. */
function usePageAccounts(page: ArtifactInfo): ArtifactAccount[] {
  const { invoke } = useHost()
  const [accounts, setAccounts] = useState<ArtifactAccount[]>([])
  const wanted = !!(page.capabilities.mail || page.capabilities.calendar)
  useEffect(() => {
    if (!wanted) return
    let current = true
    void invoke('artifacts.accounts')
      .then((found) => current && setAccounts(found))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [invoke, wanted])
  return accounts
}

/** The accounts of one kind allowed by these choices; an account not chosen either way is allowed when `fresh`. */
const chosenAccounts = (
  kind: 'mail' | 'calendar',
  chosen: Record<string, boolean>,
  accounts: ArtifactAccount[],
  fresh: boolean,
) => accounts.filter((account) => account[kind] && (chosen[`${kind}:${account.id}`] ?? fresh)).map(({ id }) => id)

export const runStatusLabel = (status: ArtifactRun['status']) =>
  ({
    running: t('Running'),
    done: t('Done'),
    failed: t('Failed'),
    stopped: t('Stopped'),
    undone: t('Undone'),
  })[status]

/** The grants a set of choices makes; AI keeps its model and daily limit. */
function grantsOf(
  chosen: Record<string, boolean>,
  model: 'fast' | 'smart',
  daily: number,
  page: ArtifactInfo,
  accounts: ArtifactAccount[],
  fresh: boolean,
): ArtifactGrants {
  const grants: ArtifactGrants = {}
  for (const name of declaredCapabilities(page.capabilities)) {
    const on = chosen[name] ?? false
    if (name === 'ai')
      grants.ai = on
        ? {
            model,
            daily,
            ...(page.capabilities.ai?.web ? { web: !!chosen['ai:web'] } : {}),
            ...(page.capabilities.ai?.mcp?.length
              ? {
                  mcp: page.capabilities.ai.mcp.filter((server) => chosen[`ai:mcp:${server}`]),
                  mcpReads: page.capabilities.ai.mcp.filter(
                    (server) => chosen[`ai:mcp:${server}`] && chosen[`ai:mcpReads:${server}`],
                  ),
                }
              : {}),
          }
        : false
    else if (name === 'ramu')
      grants.ramu = on ? (page.capabilities.ramu?.sources ?? []).filter((source) => chosen[`ramu:${source}`]) : false
    // Each declared service is allowed unless its box was cleared.
    else if (name === 'services')
      grants.services = on
        ? (page.capabilities.services?.services ?? []).filter((service) => chosen[`services:${service}`] !== false)
        : false
    else if (name === 'mail' || name === 'calendar') {
      const allowed = on ? chosenAccounts(name, chosen, accounts, fresh) : []
      grants[name] = allowed.length ? allowed : false
    } else grants[name] = on
  }
  return grants
}

function GrantChoices({
  page,
  names,
  chosen,
  setChosen,
  model,
  setModel,
  daily,
  setDaily,
  accounts,
  fresh,
}: {
  page: ArtifactInfo
  accounts: ArtifactAccount[]
  /** Accounts nobody chose either way start allowed, as in the first ask. */
  fresh: boolean
  names: ArtifactCapability[]
  chosen: Record<string, boolean>
  setChosen(next: Record<string, boolean>): void
  model: 'fast' | 'smart'
  setModel(model: 'fast' | 'smart'): void
  daily: number
  setDaily(daily: number): void
}) {
  useLanguage()
  return (
    <div className="flex flex-col gap-2">
      {names.map((name) => (
        <label key={name} className="flex items-start gap-2">
          <Checkbox
            className="mt-0.5"
            checked={chosen[name] ?? false}
            onCheckedChange={(checked) => setChosen({ ...chosen, [name]: checked === true })}
          />
          <span>{capabilityLine(name, page)}</span>
        </label>
      ))}
      {names.includes('ai') && chosen.ai && (
        <div className="ml-6 flex flex-wrap items-center gap-2 text-caption">
          <span className="text-muted-foreground">{t('Model')}</span>
          {(['fast', 'smart'] as const).map((value) => (
            <Button
              key={value}
              variant="ghost"
              aria-pressed={model === value}
              className={`${GHOST_TEXT_BUTTON_CLASS} aria-pressed:bg-raised aria-pressed:text-foreground`}
              onClick={() => setModel(value)}
            >
              {value === 'fast' ? t('Fast') : t('Smart')}
            </Button>
          ))}
          <label className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t('Requests a day')}</span>
            <Input
              type="number"
              min={1}
              max={500}
              className="w-20"
              value={daily}
              onChange={(event) => setDaily(Math.max(1, Math.min(500, Number(event.target.value) || 1)))}
            />
          </label>
          {page.capabilities.ai?.web && (
            <label className="flex basis-full items-center gap-2">
              <Checkbox
                checked={!!chosen['ai:web']}
                onCheckedChange={(checked) => setChosen({ ...chosen, 'ai:web': checked === true })}
              />
              {t('Let its runs search the web')}
            </label>
          )}
          {(page.capabilities.ai?.mcp ?? []).map((server) => (
            <label key={server} className="flex basis-full items-center gap-2">
              <Checkbox
                checked={!!chosen[`ai:mcp:${server}`]}
                onCheckedChange={(checked) => setChosen({ ...chosen, [`ai:mcp:${server}`]: checked === true })}
              />
              {t('Let its runs use {server}; each call asks you first', { server })}
            </label>
          ))}
          {(page.capabilities.ai?.mcp ?? [])
            .filter((server) => chosen[`ai:mcp:${server}`])
            .map((server) => (
              <label key={`reads:${server}`} className="ml-6 flex basis-full items-center gap-2">
                <Checkbox
                  checked={!!chosen[`ai:mcpReads:${server}`]}
                  onCheckedChange={(checked) => setChosen({ ...chosen, [`ai:mcpReads:${server}`]: checked === true })}
                />
                {t('Run {server}’s read-only tools without asking, so routine runs keep going', { server })}
              </label>
            ))}
        </div>
      )}
      {names.includes('services') && chosen.services && (
        <div className="ml-6 flex flex-col gap-1 text-caption">
          {(page.capabilities.services?.services ?? []).map((service) => (
            <label key={service} className="flex items-center gap-2">
              <Checkbox
                checked={chosen[`services:${service}`] !== false}
                onCheckedChange={(checked) => setChosen({ ...chosen, [`services:${service}`]: checked === true })}
              />
              {service}
            </label>
          ))}
        </div>
      )}
      {(['mail', 'calendar'] as const)
        .filter((kind) => names.includes(kind) && chosen[kind])
        .map((kind) => {
          const usable = accounts.filter((account) => account[kind])
          return (
            <div key={kind} className="ml-6 flex flex-col gap-1 text-caption">
              {usable.length ? (
                usable.map((account) => (
                  <label key={account.id} className="flex items-center gap-2">
                    <Checkbox
                      checked={chosen[`${kind}:${account.id}`] ?? fresh}
                      onCheckedChange={(checked) =>
                        setChosen({ ...chosen, [`${kind}:${account.id}`]: checked === true })
                      }
                    />
                    {account.label === account.service ? account.label : `${account.label} · ${account.service}`}
                  </label>
                ))
              ) : (
                <span className="text-muted-foreground">
                  {t(
                    'No Google or Microsoft account is signed in with this on. Add one in Settings → Work and tools → Connectors.',
                  )}
                </span>
              )}
            </div>
          )
        })}
      {names.includes('ramu') && chosen.ramu && (
        <div className="ml-6 flex flex-col gap-1 text-caption">
          {(page.capabilities.ramu?.sources ?? []).map((source) => (
            <label key={source} className="flex items-center gap-2">
              <Checkbox
                checked={!!chosen[`ramu:${source}`]}
                onCheckedChange={(checked) => setChosen({ ...chosen, [`ramu:${source}`]: checked === true })}
              />
              {source === 'activity'
                ? t('Token use by day and provider')
                : source === 'threads'
                  ? t('Thread titles and states')
                  : t('Pull requests on threads')}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

/** Shown the first time a page asks for something, and again when a new version asks for more. */
export function GrantSheet({ page, onDone }: { page: ArtifactInfo; onDone(): void }) {
  useLanguage()
  const { invoke } = useHost()
  const [chosen, setChosen] = useState<Record<string, boolean>>(() => ({
    ...Object.fromEntries(page.pendingGrants.map((name) => [name, true])),
    'ai:web': true,
  }))
  const [model, setModel] = useState<'fast' | 'smart'>(page.capabilities.ai?.quality ?? 'fast')
  const [daily, setDaily] = useState(page.capabilities.ai?.daily ?? 200)
  const [busy, setBusy] = useState(false)
  const accounts = usePageAccounts(page)
  const save = async (all: Record<string, boolean>) => {
    setBusy(true)
    try {
      const grants = grantsOf(all, model, daily, page, accounts, true)
      await invoke(
        'artifacts.grant',
        page.id,
        Object.fromEntries(
          Object.entries(grants).filter(([name]) => page.pendingGrants.includes(name as ArtifactCapability)),
        ),
      )
      onDone()
    } catch (error) {
      notifyError(error instanceof Error ? error.message : String(error), page.title)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={t('{title} asks to', { title: page.title })}
      confirmLabel={t('Allow')}
      busy={busy}
      onConfirm={() => void save(chosen)}
      onCancel={() => void save({})}
    >
      <GrantChoices
        page={page}
        names={page.pendingGrants}
        chosen={chosen}
        setChosen={setChosen}
        model={model}
        setModel={setModel}
        daily={daily}
        setDaily={setDaily}
        accounts={accounts}
        fresh
      />
      <p className="mt-3 text-caption text-muted-foreground">
        {t('The artifact never sees your keys or other artifacts. Change this later in Artifact settings.')}
      </p>
    </Dialog>
  )
}

/** Grants, usage, run history with Undo, share links and records export and import. */
export function PageSettings({ page, onClose }: { page: ArtifactInfo; onClose(): void }) {
  useLanguage()
  const { invoke, id: hostId } = useHost()
  const { on } = useHostRuntime()
  const names = declaredCapabilities(page.capabilities)
  const [chosen, setChosen] = useState<Record<string, boolean>>(() => ({
    ...Object.fromEntries(names.map((name) => [name, !!page.grants[name]])),
    'ai:web': !!(page.grants.ai && page.grants.ai.web),
    ...Object.fromEntries(((page.grants.ai && page.grants.ai.mcp) || []).map((server) => [`ai:mcp:${server}`, true])),
    ...Object.fromEntries(
      ((page.grants.ai && page.grants.ai.mcpReads) || []).map((server) => [`ai:mcpReads:${server}`, true]),
    ),
    ...Object.fromEntries(
      (page.capabilities.services?.services ?? []).map((service) => [
        `services:${service}`,
        !!(page.grants.services && page.grants.services.includes(service)),
      ]),
    ),
    ...Object.fromEntries(
      (['mail', 'calendar'] as const).flatMap((kind) => {
        const granted = page.grants[kind]
        return (granted || []).map((id) => [`${kind}:${id}`, true])
      }),
    ),
  }))
  const accounts = usePageAccounts(page)
  const [model, setModel] = useState<'fast' | 'smart'>((page.grants.ai && page.grants.ai.model) || 'fast')
  const [daily, setDaily] = useState((page.grants.ai && page.grants.ai.daily) || 200)
  const [usage, setUsage] = useState<ArtifactUsage | null>(null)
  const [runs, setRuns] = useState<ArtifactRun[]>([])
  const [shares, setShares] = useState<ArtifactShare[]>([])
  const [editorName, setEditorName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  useEffect(() => {
    const load = () => {
      void invoke('artifacts.usage', page.id)
        .then(setUsage)
        .catch(() => {})
      void invoke('artifacts.runs', page.id)
        .then(setRuns)
        .catch(() => {})
      void invoke('artifacts.shares', page.id)
        .then(setShares)
        .catch(() => {})
    }
    load()
    return on('artifacts:changed', (payload) => {
      if (payload.artifactId === page.id) load()
    })
  }, [invoke, on, page.id])
  const act = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      notifyError(error instanceof Error ? error.message : String(error), page.title)
    }
  }
  // Making, renewing or revoking a link changes no artifact, so the list is read again here rather than on a change.
  const actOnShares = (work: () => Promise<unknown>) =>
    act(async () => {
      await work()
      setShares(await invoke('artifacts.shares', page.id))
    })
  const shareLink = (share: ArtifactShare) =>
    artifactLink({ computerId: hostId, artifactId: share.artifactId, share: share.token })
  return (
    <Dialog
      title={t('Artifact settings')}
      confirmLabel={t('Save')}
      busy={busy}
      onCancel={onClose}
      onConfirm={() => {
        setBusy(true)
        void act(() =>
          invoke('artifacts.grant', page.id, grantsOf(chosen, model, daily, page, accounts, false)),
        ).finally(() => {
          setBusy(false)
          onClose()
        })
      }}
    >
      <div className="flex flex-col gap-4">
        {names.length ? (
          <section>
            <h4 className="m-0 mb-1.5 text-body font-medium text-foreground">{t('Allowed')}</h4>
            <GrantChoices
              page={page}
              names={names}
              chosen={chosen}
              setChosen={setChosen}
              model={model}
              setModel={setModel}
              daily={daily}
              setDaily={setDaily}
              accounts={accounts}
              fresh={false}
            />
            {usage && (
              <p className="mt-2 mb-0 text-caption text-muted-foreground">
                {t('Today: {ai} model requests, {notify} notifications', { ai: usage.ai, notify: usage.notify })}
              </p>
            )}
          </section>
        ) : (
          <p className="m-0 text-muted-foreground">{t('This artifact uses nothing beyond its own frame.')}</p>
        )}
        <PublicPageSection page={page} />
        <section>
          <h4 className="m-0 mb-1.5 text-body font-medium text-foreground">{t('Share links')}</h4>
          <p className="mt-0 mb-2 text-caption text-muted-foreground">
            {t('For devices paired with this host. Links expire after 30 days unless renewed.')}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void actOnShares(() => invoke('artifacts.share', page.id, false))}>
              {t('Read-only link')}
            </Button>
            {page.capabilities.records && (
              <Button
                variant="outline"
                onClick={() => void actOnShares(() => invoke('artifacts.share', page.id, true))}
              >
                {t('Link that can add records')}
              </Button>
            )}
          </div>
          {page.kind === 'doc' && (
            <form
              className="mt-2 flex items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                const name = editorName.trim()
                if (!name) return
                void actOnShares(() => invoke('artifacts.share', page.id, false, name)).then(() => setEditorName(''))
              }}
            >
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-caption text-muted-foreground">
                {t('Who may edit its text')}
                <Input value={editorName} maxLength={60} onChange={(event) => setEditorName(event.target.value)} />
              </label>
              <Button type="submit" variant="outline" disabled={!editorName.trim()}>
                {t('Link that lets them edit')}
              </Button>
            </form>
          )}
          {shares.map((share) => (
            <div key={share.token} className="mt-1.5 flex items-center gap-1.5 text-caption">
              <span className="min-w-0 flex-1 truncate">
                {share.editor
                  ? t('{name} can edit', { name: share.editor })
                  : share.canAdd
                    ? t('Can add records')
                    : t('Read-only')}{' '}
                · {t('expires {when}', { when: new Date(share.expiresAt).toLocaleDateString() })}
              </span>
              <Button
                variant="ghost"
                className={GHOST_TEXT_BUTTON_CLASS}
                onClick={() => void navigator.clipboard?.writeText(shareLink(share))}
              >
                {t('Copy link')}
              </Button>
              <Button
                variant="ghost"
                className={GHOST_TEXT_BUTTON_CLASS}
                onClick={() => void actOnShares(() => invoke('artifacts.renewShare', share.token))}
              >
                {t('Renew')}
              </Button>
              <Button
                variant="ghost"
                className={GHOST_TEXT_BUTTON_CLASS}
                onClick={() => void actOnShares(() => invoke('artifacts.revokeShare', share.token))}
              >
                {t('Revoke')}
              </Button>
            </div>
          ))}
        </section>
        {page.capabilities.records && (
          <section>
            <h4 className="m-0 mb-1.5 text-body font-medium text-foreground">{t('Records')}</h4>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() =>
                  void act(async () => {
                    const exported = await invoke('artifacts.exportRecords', page.id)
                    saveFile({ name: `${page.title}.json`, content: exported.json, mimeType: 'application/json' })
                    for (const [name, csv] of Object.entries(exported.csv))
                      saveFile({ name: `${page.title}-${name}.csv`, content: csv, mimeType: 'text/csv' })
                  })
                }
              >
                {t('Export records')}
              </Button>
              {Object.keys(page.capabilities.records).map((collection) => (
                <label key={collection} className="inline-flex cursor-pointer items-center">
                  <span className="rounded-md border border-border px-3 py-1 text-body">
                    {t('Import CSV into {collection}', { collection })}
                  </span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file)
                        void act(async () => {
                          const { added } = await invoke('artifacts.importCsv', page.id, collection, await file.text())
                          setStatus(t('Imported {count} records', { count: added }))
                        })
                    }}
                  />
                </label>
              ))}
            </div>
            {status && (
              <p role="status" className="mt-1.5 mb-0 text-caption text-muted-foreground">
                {status}
              </p>
            )}
          </section>
        )}
        {runs.length > 0 && (
          <section>
            <h4 className="m-0 mb-1.5 text-body font-medium text-foreground">{t('History')}</h4>
            {runs.slice(0, 20).map((run) => (
              <div key={run.id} className="border-b border-border py-1.5 text-caption last:border-0">
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    className={`${GHOST_TEXT_BUTTON_CLASS} min-w-0 flex-1 justify-start truncate`}
                    aria-expanded={open === run.id}
                    onClick={() => setOpen(open === run.id ? null : run.id)}
                  >
                    {run.name ? (page.capabilities.runs?.[run.name]?.label ?? run.name) : run.task.slice(0, 60)}
                  </Button>
                  <span className="flex-none text-muted-foreground">
                    {runStatusLabel(run.status)} · {timeAgo(run.startedAt)}
                    {run.changes ? ` · ${t('{count} changes', { count: run.changes })}` : ''}
                  </span>
                  {run.changes > 0 && run.status !== 'undone' && run.status !== 'running' && (
                    <Button
                      variant="ghost"
                      className={GHOST_TEXT_BUTTON_CLASS}
                      onClick={() => void act(() => invoke('artifacts.runUndo', run.id))}
                    >
                      {t('Undo run')}
                    </Button>
                  )}
                </div>
                {open === run.id && (
                  <ol className="m-0 mt-1 pl-5 text-muted-foreground">
                    {run.steps.map((step, index) => (
                      <li key={index}>{step.text}</li>
                    ))}
                    {run.error && <li className="text-bad">{run.error}</li>}
                  </ol>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    </Dialog>
  )
}
