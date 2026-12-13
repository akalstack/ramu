import { useState } from 'react'
import { Layers, Monitor, TriangleAlert, X } from '@/icons'
import { sameValue, type SettingSchema } from '@ramu/shared/settingsCompatibility'
import { differsText, overrideChoices, scopeLabel } from '@ramu/shared/settingScopes'
import { Menu } from '../Menu'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ramu } from '../ipc'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import type { SettingsScope } from './SettingsScope'
import { changeWithUndo } from './applyNow'

/** A value as a person reads it, from its type alone: On, Off, a choice's words, a count, or Custom. */
function readable(value: unknown, schema: SettingSchema): string {
  // A setting whose default is "none" lets Ramu decide, such as how many agents run at once.
  if (value === null && schema.default === null) return t('Automatic')
  if (value === null || value === undefined) return t('Not set')
  if (typeof value === 'boolean') return value ? t('On') : t('Off')
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') {
    if (!value) return t('Empty')
    if (!schema.enum) return value
    const words = value.replace(/[-_]+/g, ' ')
    return words.charAt(0).toUpperCase() + words.slice(1)
  }
  if (Array.isArray(value)) return t(value.length === 1 ? '1 item' : '{0} items', { 0: value.length })
  if (typeof value === 'object' && typeof (value as { model?: unknown }).model === 'string')
    return (value as { model: string }).model
  return t('Custom')
}

/**
 * Where one setting lives, beside its title. A setting kept on one host or on this device names it when its page is
 * about something else. A setting kept on every host has a quiet icon that opens every host's value; where hosts hold
 * different values the row says "Differs on 1 host" with **Make all match**. A `hybrid` setting lists its per-host
 * overrides, each removable, and adds one from **Override…**.
 */
export function SettingHosts({
  path,
  scope,
  inline = false,
}: {
  path: string
  scope: SettingsScope
  /** Right after the setting's title, on its line, instead of on a line of its own. */
  inline?: boolean
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  if (!scope.ready) return null
  const where = scope.scopeOf(path)
  const wrapper = `items-center gap-1.5 text-caption font-normal ${inline ? 'ml-1.5 inline-flex align-middle' : 'mt-1 flex'}`
  if (where === 'device' || where === 'host') {
    // On its own kind of page, or with one host, the page already says where it lives.
    if (where === scope.pageScope || scope.available.length < 2) return null
    const name = scope.available.find((computer) => computer.id === scope.target)?.name ?? t('This host')
    return <span className={`${wrapper} text-muted-foreground`}>{scopeLabel(where, name, t)}</span>
  }
  const hosts = scope.hosts(path)
  if (!hosts.length) return null
  const unknown = hosts.filter((host) => host.state === 'unknown')
  const differing = scope.differing(path)
  const different = new Set(differing.map((host) => host.id))
  const hybrid = where === 'hybrid'
  const canMatch = !hybrid && differing.some((host) => !host.locked)
  const run = (done: string, change: () => Promise<() => Promise<void>>) => {
    setOpen(false)
    setProblem(null)
    void changeWithUndo(done, change).catch((reason: unknown) => setProblem(errorText(reason)))
  }
  /** Gives every host that differs the value the row shows, saved at once with Undo. */
  const matchHosts = () => run(t('Every host matches'), () => scope.match([path]))
  const schemaOf = (id: string) => {
    const host = hosts.find((entry) => entry.id === id)
    return host && (host.state === 'ready' || host.state === 'locked') ? host.schema : undefined
  }
  // The value every host without an override holds, and the hosts that could take one: connected, changeable from
  // here and holding that value now. A page set to one host edits that host's own value in the row itself.
  const sharing = hosts.find((host) => (host.state === 'ready' || host.state === 'locked') && !different.has(host.id))
  const shared = sharing && 'value' in sharing ? { value: sharing.value, schema: sharing.schema } : undefined
  const overridable =
    hybrid && !scope.single && scope.connectedHosts.length > 1
      ? hosts.filter((host) => host.state === 'ready' && !different.has(host.id))
      : []
  const choices = shared ? overrideChoices(shared.schema).filter((value) => !sameValue(value, shared.value)) : []
  const restart = async () => {
    setRestarting(true)
    setProblem(null)
    try {
      // Resolves once the restarted service answers, with the settings its build knows.
      await ramu.invoke('background.restartService', 'keep')
      scope.reload()
    } catch (reason) {
      setProblem(errorText(reason))
      setRestarting(false)
      return
    }
    setRestarting(false)
    setOpen(false)
  }
  const status = unknown.length
    ? t('Not on {0}', { 0: unknown.map((host) => host.name).join(', ') })
    : differing.length && !hybrid
      ? differsText(differing.length, t)
      : null
  return (
    <span className={wrapper}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('This setting on each host')}
              title={t('This setting on each host')}
              className={`${inline ? '' : '-ml-1'} size-5 min-h-0 p-0 text-muted-foreground transition-opacity ${
                status ? 'opacity-100' : 'opacity-0 [.settings-row:hover_&]:opacity-100 focus-visible:opacity-100'
              } ${unknown.length ? 'text-need' : differing.length ? 'text-brand' : ''}`}
            />
          }
        >
          {unknown.length ? <TriangleAlert size={12} /> : <Layers size={12} />}
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={6} className="w-[min(340px,calc(100vw-16px))] gap-2 p-3">
          <p className="m-0 text-caption font-medium text-muted-foreground">{t('On each host')}</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {hosts.map((host) => {
              // The linked hosts that differ from the one Settings edits are the ones to look at.
              const differs = different.has(host.id)
              return (
                <li key={host.id} className="flex items-start gap-2 rounded-(--radius-s) px-1.5 py-1 text-control">
                  <Monitor size={13} className="mt-[3px] flex-none text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">
                      {host.name}
                      {host.current && <span className="text-muted-foreground"> · {t('this computer')}</span>}
                    </span>
                    {host.state === 'unknown' && (
                      <span className="block text-caption text-need">
                        {host.current
                          ? t('Its background service runs an older Ramu. Restart it to change this here.')
                          : t('This host runs an older Ramu. Update it to change this there.')}
                      </span>
                    )}
                    {host.state === 'unreachable' && (
                      <span className="block text-caption text-muted-foreground">
                        {host.reason ?? t('This host is offline.')}
                      </span>
                    )}
                    {host.state === 'locked' && (
                      <span className="block text-caption text-muted-foreground">{t('Read only from here')}</span>
                    )}
                  </span>
                  {(host.state === 'ready' || host.state === 'locked') && (
                    <span className="flex flex-none flex-col items-end">
                      <span className={differs ? 'text-brand' : 'text-foreground'}>
                        {readable(host.value, host.schema)}
                      </span>
                      <span className="text-caption text-muted-foreground">
                        {host.isDefault ? t('Default') : t('Changed')}
                      </span>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {problem && (
            <p role="alert" className="m-0 text-caption text-bad">
              {problem}
            </p>
          )}
          {(canMatch || unknown.some((host) => host.current)) && (
            <div className="flex flex-wrap justify-end gap-1 border-t border-(--line) pt-2">
              {unknown.some((host) => host.current) && (
                <Button size="sm" variant="secondary" disabled={restarting} onClick={() => void restart()}>
                  {t('Restart service')}
                </Button>
              )}
              {canMatch && (
                <Button size="sm" variant="secondary" onClick={matchHosts}>
                  {t('Make all match')}
                </Button>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {status && <span className={unknown.length ? 'text-need' : 'text-muted-foreground'}>{status}</span>}
      {!unknown.length && canMatch && (
        <Button variant="ghost" size="xs" onClick={matchHosts}>
          {t('Make all match')}
        </Button>
      )}
      {hybrid &&
        differing.map((host) => {
          const schema = schemaOf(host.id)
          return (
            <span key={host.id} className="inline-flex items-center gap-0.5 text-muted-foreground">
              {t('Override on {0}', { 0: host.name })}
              {schema && <span className="text-foreground">· {readable(host.value, schema)}</span>}
              {!host.locked && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="size-4 min-h-0 p-0"
                  aria-label={t('Remove override on {0}', { 0: host.name })}
                  title={t('Remove override on {0}', { 0: host.name })}
                  onClick={() =>
                    run(t('Override removed on {0}', { 0: host.name }), () => scope.removeOverride(path, host.id))
                  }
                >
                  <X size={11} />
                </Button>
              )}
            </span>
          )
        })}
      {overridable.length > 0 && choices.length > 0 && shared && (
        <span
          className={
            differing.length
              ? ''
              : 'opacity-0 transition-opacity [.settings-row:hover_&]:opacity-100 focus-within:opacity-100'
          }
        >
          <Menu
            label={t('Override on a host')}
            className="h-5 rounded-(--radius-s) border-transparent bg-transparent px-1 text-caption text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover"
            icon={t('Override…')}
            items={overridable.map((host) => ({
              key: host.id,
              label: host.name,
              submenu: choices.map((value, index) => ({
                key: String(index),
                label: readable(value, shared.schema),
                onSelect: () =>
                  run(t('Override on {0}', { 0: host.name }), () => scope.setOverride(path, host.id, value)),
              })),
            }))}
          />
        </span>
      )}
      {problem && !open && (
        <span role="alert" className="text-bad">
          {problem}
        </span>
      )}
    </span>
  )
}
