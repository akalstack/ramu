import { useState } from 'react'
import { pluginAppliesIn, type InstalledPlugin, type PluginReview } from '@ramu/shared/plugins'
import type { Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { displayName, ExtensionIcon } from '../connectors/parts'
import { TrustBadge } from './TrustBadge'

/** One labelled switch line, the same shape for the plugin, each project and auto-update. */
function SwitchLine({
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  label: string
  help?: string
  checked: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-control text-foreground">{label}</span>
        {help && <span className="text-caption text-muted-foreground">{help}</span>}
      </span>
      <Switch size="sm" aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}

/**
 * An installed plugin: who vouches for it, what it added, where it applies, and its update. Turning it off in a project
 * hides its connectors, skills, servers and commands from that project's threads without removing anything.
 */
export function PluginDetail({
  plugin,
  projects,
  onChanged,
  onReview,
  onClose,
}: {
  plugin: InstalledPlugin
  projects: readonly Project[]
  onChanged: (plugin: InstalledPlugin | null) => void
  /** An update's permission screen, opened from Update. */
  onReview: (review: PluginReview) => void
  onClose: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const act = <T,>(key: string, run: () => Promise<T>, then: (value: T) => void) => {
    setBusy(key)
    setError(null)
    run().then(
      (value) => {
        setBusy(null)
        then(value)
      },
      (reason) => {
        setBusy(null)
        setError(errorText(reason))
      },
    )
  }
  if (removing)
    return (
      <Dialog
        title={t('Uninstall {name}?', { name: displayName(plugin.name) })}
        confirmLabel={t('Uninstall')}
        danger
        busy={busy === 'remove'}
        error={error}
        onConfirm={() =>
          act(
            'remove',
            () => invoke('plugins.uninstall', plugin.id),
            () => onChanged(null),
          )
        }
        onCancel={() => setRemoving(false)}
      >
        <p className="m-0 text-control text-foreground">
          {t('Its connectors, skills, MCP servers and routine templates are removed, with the keys it saved.')}
        </p>
      </Dialog>
    )
  const parts = [
    ...plugin.parts.connectors.map((part) => ({ kind: t('Connector'), name: part.label })),
    ...plugin.parts.skills.map((part) => ({ kind: t('Skill'), name: part.name })),
    ...plugin.parts.mcp.map((part) => ({ kind: t('MCP server'), name: part.name })),
    ...plugin.parts.routines.map((part) => ({ kind: t('Routine template'), name: part.name })),
    ...plugin.parts.deliverTargets.map((part) => ({
      kind: t('Deploy target'),
      name: `${part.label} (${part.envs.join(', ')})`,
    })),
    ...(plugin.parts.cli ? [{ kind: t('Command-line tool'), name: plugin.parts.cli }] : []),
  ]
  return (
    <Dialog
      title={displayName(plugin.name)}
      confirmLabel={t('Done')}
      cancellable={false}
      error={error}
      onConfirm={onClose}
      onCancel={onClose}
      footerLeading={
        <Button size="sm" variant="ghost" className="hover:text-bad" onClick={() => setRemoving(true)}>
          {t('Uninstall')}
        </Button>
      }
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <ExtensionIcon name={plugin.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <TrustBadge trust={plugin.trust} />
              <span className="text-caption text-muted-foreground">
                {t('Version {0}', { 0: plugin.version })}
                {plugin.author ? ` · ${plugin.author}` : ''}
              </span>
            </div>
            {plugin.description && <p className="m-0 text-control text-foreground">{plugin.description}</p>}
            <p className="m-0 truncate font-mono text-caption text-muted-foreground" title={plugin.source.location}>
              {plugin.source.location}
              {plugin.source.commit ? ` @ ${plugin.source.commit.slice(0, 12)}` : ''}
            </p>
          </div>
        </div>
        {plugin.update && (
          <div className="flex items-center justify-between gap-3 rounded-(--radius-s) bg-(--accent-wash) px-3 py-2">
            <span className="flex min-w-0 flex-col">
              <span className="text-control text-foreground">
                {t('Version {0} is ready', { 0: plugin.update.version })}
              </span>
              <span className="text-caption text-muted-foreground">
                {plugin.update.widens
                  ? t('It asks for more than before; review what changes.')
                  : t('Review what changes, then update.')}
              </span>
            </span>
            <Button
              size="sm"
              disabled={busy !== null}
              onClick={() => act('update', () => invoke('plugins.reviewUpdate', plugin.id), onReview)}
            >
              {t('Review update')}
            </Button>
          </div>
        )}
        <div className="flex flex-col rounded-(--radius-s) bg-fill px-3 py-1">
          <SwitchLine
            label={t('On')}
            help={t('Off hides everything it adds from every thread.')}
            checked={plugin.enabled}
            disabled={busy !== null}
            onChange={(on) => act('on', () => invoke('plugins.turnOn', plugin.id, on), onChanged)}
          />
          {plugin.trust === 'official' && (
            <SwitchLine
              label={t('Update by itself')}
              help={t('Only updates that ask for nothing new. Others still wait for you.')}
              checked={plugin.autoUpdate}
              disabled={busy !== null}
              onChange={(on) => act('auto', () => invoke('plugins.setAutoUpdate', plugin.id, on), onChanged)}
            />
          )}
        </div>
        {projects.length > 0 && (
          <section className="flex flex-col gap-1" aria-label={t('Projects')}>
            <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('Use in projects')}</h4>
            <div className="flex flex-col px-1">
              {projects.map((project) => (
                <SwitchLine
                  key={project.id}
                  label={project.name}
                  checked={pluginAppliesIn(plugin, project.id)}
                  disabled={busy !== null || !plugin.enabled}
                  onChange={(on) =>
                    act(
                      `project:${project.id}`,
                      () => invoke('plugins.setProjectEnabled', plugin.id, project.id, on),
                      onChanged,
                    )
                  }
                />
              ))}
            </div>
          </section>
        )}
        {parts.length > 0 && (
          <section className="flex flex-col gap-1" aria-label={t('What it added')}>
            <h4 className="m-0 text-caption font-medium text-(--text-3)">{t('What it added')}</h4>
            <ul className="m-0 flex list-none flex-col p-0">
              {parts.map((part) => (
                <li key={`${part.kind}:${part.name}`} className="flex h-7 items-center gap-2 text-control">
                  <span className="w-36 flex-none truncate text-muted-foreground">{part.kind}</span>
                  <span className="min-w-0 truncate text-foreground">{part.name}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  )
}
