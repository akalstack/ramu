import { useId, useRef, useState } from 'react'
import type { AgentProvider, Project } from '@ramu/shared/types'
import {
  mcpAddressProblem,
  namesPrivateHost,
  sameMcpOrigin,
  serverNameFromUrl,
  type McpConnectorConnection,
  type McpScope,
} from '@ramu/shared/mcp'
import { CHAT_APPS_PLACE, scopeForPlace, withChatApp } from '@ramu/shared/chatAppTools'
import { tidyLogins } from '@ramu/shared/mcpUse'
import { AGENT_PROVIDERS, providerName } from '@ramu/shared/providers/providers'
import { Globe, KeyRound, SquareTerminal } from '@/icons'
import { ChoiceChip, ChoiceChips } from '@/components/choice-group'
import { Button } from '@/components/desktop-button'
import { Input, Textarea } from '@/components/desktop-input'
import { Checkbox } from '@/components/desktop-checkbox'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { ProviderIcon } from '../models/ProviderIcon'
import { Dialog } from '../Menu'
import { t } from '../i18n'
import { LoginChips, type ChatAppChoice } from './UseFor'
import type { LoginNames } from './loginNames'

export type Definition = Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>
/** A server's headers or variables, by name: each value is written to the host's credential store and never read back. */
function CredentialFields({
  names,
  kind,
  busy,
  onSet,
  onRemove,
}: {
  names: string[]
  kind: 'header' | 'env'
  busy: boolean
  onSet(name: string, value: string): void
  onRemove(name: string): void
}) {
  const id = useId()
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const valid = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(name) && value.length > 0
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend>{t(kind === 'header' ? 'Request headers (write-only)' : 'Environment secrets (write-only)')}</legend>
      <p className="m-0 text-caption text-muted-foreground">
        {t('Values are stored on this host and are never shown again. Replacing one asks for approval again.')}
      </p>
      {names.map((entry) => (
        <div key={entry} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-caption">
            {entry === 'mcp-oauth' ? t('OAuth sign-in') : entry}
          </span>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onRemove(entry)}>
            {t('Remove')}
          </Button>
        </div>
      ))}
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>{t(kind === 'header' ? 'Header name' : 'Variable name')}</FieldLabel>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={kind === 'header' ? 'Authorization' : 'SERVICE_API_KEY'}
          autoComplete="off"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-value`}>{t('Value')}</FieldLabel>
        <Input
          id={`${id}-value`}
          type="password"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="new-password"
        />
      </Field>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={busy || !valid}
          onClick={() => {
            onSet(name, value)
            setName('')
            setValue('')
          }}
        >
          {t(names.includes(name) ? 'Replace credential' : 'Save credential')}
        </Button>
      </div>
    </fieldset>
  )
}

/** A group of choices in the editor, labelled like its text fields so the form reads as one column of equal parts. */
const LEGEND = 'mb-2 text-sm leading-snug font-medium'
/** The dialog's surface matches the toggle's own pressed fill, so the chosen option gets one it can be seen on. */
const SEGMENT = 'text-muted-foreground aria-pressed:bg-fill-hover aria-pressed:text-foreground'

export function ConnectionEditor({
  initial,
  projects,
  chatApps = [],
  defaultProject,
  loginsOf,
  hostName,
  busy,
  error,
  onSave,
  onCancel,
  onSetCredential,
  onRemoveCredential,
}: {
  initial?: McpConnectorConnection
  projects: Project[]
  /** Linked chat apps, so a server can be kept to them alone. */
  chatApps?: ChatAppChoice[]
  defaultProject?: string
  /** Each agent's logins, on a host that keeps a choice of them per server. */
  loginsOf?: LoginNames
  hostName: string
  busy: boolean
  error?: string
  onSave(value: Definition): void
  onCancel(): void
  onSetCredential(name: string, value: string): void
  onRemoveCredential(name: string): void
}) {
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const first = initial?.transport
  const [name, setName] = useState(initial?.name ?? '')
  const [kind, setKind] = useState<'http' | 'stdio'>(first?.type ?? 'http')
  const [url, setUrl] = useState(first?.type === 'http' ? first.url : '')
  // A typed private address needs no opt-in; this keeps it for a public name that resolves inside the network.
  const [privateName, setPrivateName] = useState(
    first?.type === 'http' && first.allowPrivateNetwork === true && !namesPrivateHost(first.url),
  )
  const [clientId, setClientId] = useState(first?.type === 'http' ? (first.oauthClientId ?? '') : '')
  const [command, setCommand] = useState(first?.type === 'stdio' ? first.command : '')
  const [args, setArgs] = useState(first?.type === 'stdio' ? first.args.join('\n') : '')
  const [cwd, setCwd] = useState(first?.type === 'stdio' ? first.cwd : '')
  // Every agent can use a new server; narrowing it is a choice, not a first step.
  const [providers, setProviders] = useState<AgentProvider[]>(initial?.providers ?? [...AGENT_PROVIDERS])
  const [logins, setLogins] = useState(initial?.logins)
  const [scope, setScope] = useState<McpScope>(
    initial?.scope ?? { projectIds: defaultProject ? [defaultProject] : [], hostWide: !defaultProject },
  )
  // Kept apart from the scope: no project and no chat app chosen yet reads as either choice.
  const [where, setWhere] = useState<'all' | 'chosen' | 'chat'>(
    scope.hostWide ? 'all' : !scope.projectIds.length && scope.channels?.length ? 'chat' : 'chosen',
  )
  const privateAddress = kind === 'http' && namesPrivateHost(url)
  const suggestedName = kind === 'http' ? serverNameFromUrl(url) : (command.trim().split('/').pop() ?? '')
  const live = initial?.transport
  const credentialNames = live
    ? Object.keys(live.type === 'http' ? live.headerSecretRefs : live.envSecretRefs).sort()
    : []
  // An address still being typed is not wrong yet.
  const addressProblem = kind === 'http' && URL.canParse(url) ? mcpAddressProblem(url) : null
  const leavesCredentials =
    first?.type === 'http' && credentialNames.length > 0 && URL.canParse(url) && !sameMcpOrigin(first.url, url)
  const chosenLogins = loginsOf && tidyLogins(providers, logins)
  const save = () =>
    onSave({
      name: name.trim() || suggestedName,
      // The service account only keys the server's stored credentials; identities choose accounts, not this label.
      serviceAccountId: initial?.serviceAccountId ?? 'public',
      enabled: initial?.enabled ?? true,
      scope:
        where === 'chat'
          ? scopeForPlace(scope, CHAT_APPS_PLACE, scope.channels?.map((use) => use.id) ?? [])
          : { ...scope, hostWide: where === 'all' },
      providers,
      ...(chosenLogins ? { logins: chosenLogins } : {}),
      transport:
        kind === 'http'
          ? {
              type: 'http',
              url,
              headerSecretRefs: live?.type === 'http' ? live.headerSecretRefs : {},
              ...(privateAddress || privateName ? { allowPrivateNetwork: true } : {}),
              ...(clientId.trim() ? { oauthClientId: clientId.trim() } : {}),
            }
          : {
              type: 'stdio',
              command: command.trim(),
              args: args.split('\n').filter((line) => line.length > 0),
              cwd: cwd.trim(),
              envSecretRefs: live?.type === 'stdio' ? live.envSecretRefs : {},
            },
    })
  const ready = kind === 'http' ? Boolean(url.trim()) : Boolean(command.trim() && cwd.trim())
  const chip = 'flex items-center gap-1.5 text-control'
  return (
    <Dialog
      title={t(initial ? 'Edit MCP server' : 'Add MCP server')}
      confirmLabel={t(initial ? 'Save' : 'Add server')}
      onCancel={onCancel}
      onConfirm={() => form.current?.requestSubmit()}
      busy={busy}
      leavable
      error={error}
      confirmDisabled={
        !(name.trim() || suggestedName) ||
        !ready ||
        !!addressProblem ||
        !providers.length ||
        (where === 'chosen' && !scope.projectIds.length) ||
        (where === 'chat' && !scope.channels?.length)
      }
    >
      <form
        ref={form}
        className="min-w-0"
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) save()
        }}
      >
        {/* A fieldset is as wide as its widest content by default, so a long path would push the dialog sideways. It
            stays editable while the server is still being turned on. */}
        <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          {!initial && (
            <ChoiceChips
              size="sm"
              className="grid w-full grid-cols-2 gap-1.5"
              aria-label={t('Type')}
              value={[kind]}
              onValueChange={(values) => values[0] && setKind(values[0] as 'http' | 'stdio')}
            >
              <ChoiceChip value="http" className={`h-8 justify-center gap-1.5 px-2.5 ${SEGMENT}`}>
                <Globe size={13} aria-hidden />
                {t('Remote server')}
              </ChoiceChip>
              <ChoiceChip value="stdio" className={`h-8 justify-center gap-1.5 px-2.5 ${SEGMENT}`}>
                <SquareTerminal size={13} aria-hidden />
                {t('Local command')}
              </ChoiceChip>
            </ChoiceChips>
          )}
          {kind === 'http' ? (
            <Field>
              <FieldLabel htmlFor={`${id}-url`}>{t('Server URL')}</FieldLabel>
              <Input
                id={`${id}-url`}
                type="url"
                autoFocus={!initial}
                placeholder="https://mcp.deepwiki.com/mcp"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                aria-invalid={!!addressProblem}
                aria-describedby={`${id}-url-help`}
                required
              />
              <FieldDescription
                id={`${id}-url-help`}
                role={addressProblem ? 'alert' : undefined}
                className={addressProblem ? 'text-bad' : undefined}
              >
                {addressProblem
                  ? t(addressProblem)
                  : leavesCredentials
                    ? t('This is another server, so the saved keys and sign-in are removed when you save.')
                    : privateAddress
                      ? t('A private address: {host} reaches it on your network.', { host: hostName })
                      : t('If the service asks for a sign-in, Ramu offers it once the server is saved.')}
              </FieldDescription>
            </Field>
          ) : (
            <>
              <Alert>
                <AlertDescription>
                  {t(
                    'A local command runs on this host with your user’s files and processes. Ramu does not sandbox it, and saving never starts it.',
                  )}
                </AlertDescription>
              </Alert>
              <Field>
                <FieldLabel htmlFor={`${id}-command`}>{t('Executable path')}</FieldLabel>
                <Input
                  id={`${id}-command`}
                  autoFocus={!initial}
                  placeholder="/usr/local/bin/my-mcp-server"
                  value={command}
                  onChange={(event) => setCommand(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-args`}>{t('Arguments, one per line')}</FieldLabel>
                <Textarea
                  id={`${id}-args`}
                  rows={3}
                  className="font-mono text-caption break-all [field-sizing:fixed]"
                  value={args}
                  onChange={(event) => setArgs(event.target.value)}
                  spellCheck={false}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-cwd`}>{t('Working folder')}</FieldLabel>
                <Input
                  id={`${id}-cwd`}
                  placeholder="/path/to/project"
                  value={cwd}
                  onChange={(event) => setCwd(event.target.value)}
                  required
                />
              </Field>
            </>
          )}
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>{t('Name')}</FieldLabel>
            <Input
              id={`${id}-name`}
              value={name}
              placeholder={suggestedName || t('Name it')}
              onChange={(event) => setName(event.target.value)}
              maxLength={200}
            />
          </Field>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className={LEGEND}>{t('Agents that can use it')}</legend>
            <div className="grid grid-cols-3 gap-x-4 gap-y-2">
              {AGENT_PROVIDERS.map((provider) => (
                <label key={provider} className={chip}>
                  <Checkbox
                    checked={providers.includes(provider)}
                    onCheckedChange={(checked) =>
                      setProviders((current) =>
                        checked ? [...current, provider] : current.filter((entry) => entry !== provider),
                      )
                    }
                  />
                  <ProviderIcon provider={provider} size={13} />
                  {providerName(provider)}
                </label>
              ))}
            </div>
            {loginsOf && <LoginChips providers={providers} loginsOf={loginsOf} value={logins} onChange={setLogins} />}
          </fieldset>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className={LEGEND}>{t('Where should this work?')}</legend>
            <ChoiceChips
              size="sm"
              className="gap-1.5"
              aria-label={t('Where should this work?')}
              value={[where]}
              onValueChange={(values) => {
                const next = values[0]
                if (next !== 'all' && next !== 'chosen' && next !== 'chat') return
                setWhere(next)
                // One linked app is the obvious choice; with several, every one starts chosen.
                if (next === 'chat' && !scope.channels?.length)
                  setScope((current) => chatApps.reduce((value, app) => withChatApp(value, app.id, true), current))
              }}
            >
              <ChoiceChip value="all" className={`px-2.5 ${SEGMENT}`}>
                {t('Everywhere')}
              </ChoiceChip>
              <ChoiceChip value="chosen" className={`px-2.5 ${SEGMENT}`} disabled={!projects.length}>
                {t('Chosen repositories')}
              </ChoiceChip>
              {chatApps.length > 0 && (
                <ChoiceChip value="chat" className={`px-2.5 ${SEGMENT}`}>
                  {t('Only in chat apps')}
                </ChoiceChip>
              )}
            </ChoiceChips>
            {where === 'chat' && (
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {chatApps.map((app) => (
                  <label key={app.id} className={chip}>
                    <Checkbox
                      checked={!!scope.channels?.some((use) => use.id === app.id)}
                      onCheckedChange={(checked) =>
                        setScope((current) => withChatApp(current, app.id, checked === true))
                      }
                    />
                    {app.name}
                  </label>
                ))}
              </div>
            )}
            {where === 'chosen' && (
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {projects.map((project) => (
                  <label key={project.id} className={chip}>
                    <Checkbox
                      checked={scope.projectIds.includes(project.id)}
                      onCheckedChange={(checked) =>
                        setScope((current) => ({
                          ...current,
                          projectIds: checked
                            ? [...current.projectIds, project.id]
                            : current.projectIds.filter((entry) => entry !== project.id),
                        }))
                      }
                    />
                    {project.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          {kind === 'http' && (
            <div className="flex flex-col gap-4 border-t border-(--line) pt-3">
              <Field>
                <FieldLabel htmlFor={`${id}-client`}>{t('OAuth client ID')}</FieldLabel>
                <Input
                  id={`${id}-client`}
                  value={clientId}
                  onChange={(event) => setClientId(event.target.value)}
                  maxLength={500}
                  autoComplete="off"
                />
                <FieldDescription>
                  {t(
                    'Only for servers that do not register apps automatically. Use the ID the service issued for Ramu.',
                  )}
                </FieldDescription>
              </Field>
              {!privateAddress && (
                <label className={chip}>
                  <Checkbox checked={privateName} onCheckedChange={(checked) => setPrivateName(checked === true)} />
                  {t('Its name resolves to a private address on this host’s network')}
                </label>
              )}
            </div>
          )}
        </fieldset>
      </form>
      {initial ? (
        <CredentialFields
          names={credentialNames}
          kind={kind === 'http' ? 'header' : 'env'}
          busy={busy}
          onSet={onSetCredential}
          onRemove={onRemoveCredential}
        />
      ) : (
        <p className="m-0 mt-2 flex items-center gap-1.5 text-caption text-muted-foreground">
          <KeyRound size={13} aria-hidden className="flex-none" />
          {t('Save the server first, then add its credentials here.')}
        </p>
      )}
    </Dialog>
  )
}
