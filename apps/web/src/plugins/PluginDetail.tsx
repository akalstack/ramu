import { useState } from 'react'
import { displayName, installedParts } from '@ramu/shared/browseCatalog'
import { pluginAppliesIn, type InstalledPlugin } from '@ramu/shared/plugins'
import { canInstallFor, pluginUseEqual, pluginUseOf, type PluginUse } from '@ramu/shared/pluginUse'
import { updateAsk, type PluginReviews, type ReviewAsk } from '@ramu/shared/pluginReviews'
import type { Project } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Switch } from '@/components/ui/switch'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useHostPreferences } from '../connectors/hostLogins'
import { useLoginNames } from '../connectors/loginNames'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { ExtensionIcon } from '../connectors/parts'
import { PluginUsePicker } from './PluginUsePicker'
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
 * An installed plugin: who vouches for it, what it added, who gets it (same picker as install, hidden on older hosts),
 * and its update. Uninstall removes it everywhere; editing who gets it takes its parts away only where unchecked.
 */
export function PluginDetail({
  plugin,
  projects,
  reviews,
  onChanged,
  onReview,
  onClose,
}: {
  plugin: InstalledPlugin
  projects: readonly Project[]
  reviews: PluginReviews
  onChanged: (plugin: InstalledPlugin | null) => void
  /** An update's permission screen, opened from Update. */
  onReview: (ask: ReviewAsk) => void
  onClose: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const config = useHostPreferences().providerBinaries
  const loginsOf = useLoginNames()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const savedUse = pluginUseOf(plugin)
  const [draftUse, setDraftUse] = useState<PluginUse>(savedUse)
  const useDirty = !pluginUseEqual(draftUse, savedUse)
  const useAllowed = canInstallFor(draftUse)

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
        title={t('Remove {name}?', { name: displayName(plugin.name) })}
        confirmLabel={t('Remove')}
        danger
        initialFocus="cancel"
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
          {t(
            'Removes this plugin everywhere it was installed: its connectors, skills, MCP servers, routine templates and saved keys.',
          )}
        </p>
      </Dialog>
    )

  const parts = installedParts(plugin)
  const hasUseChoice = plugin.useChoice === true

  const saveOrClose = () => {
    if (hasUseChoice && useDirty) {
      if (!useAllowed.ok) return
      act(
        'use',
        () => invoke('plugins.setUse', plugin.id, draftUse),
        (next) => {
          onChanged(next)
          onClose()
        },
      )
      return
    }
    onClose()
  }

  return (
    <Dialog
      title={displayName(plugin.name)}
      confirmLabel={hasUseChoice && useDirty ? t('Save') : t('Done')}
      confirmDisabled={hasUseChoice && useDirty && !useAllowed.ok}
      cancellable={hasUseChoice && useDirty}
      error={error}
      busy={busy === 'use'}
      onConfirm={saveOrClose}
      onCancel={onClose}
      footerLeading={
        <>
          <Button size="sm" variant="ghost" className="mr-auto hover:text-bad" onClick={() => setRemoving(true)}>
            {t('Remove')}
          </Button>
          {hasUseChoice && useDirty && !useAllowed.ok && (
            <span className="text-caption text-muted-foreground">{t(useAllowed.reason)}</span>
          )}
        </>
      }
    >
      <div className="dialog-wide flex max-h-[min(560px,calc(100vh-190px))] min-w-0 flex-col gap-3 overflow-y-auto pr-2">
        <div className="flex min-w-0 items-start gap-3">
          <ExtensionIcon name={plugin.name} size={44} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <TrustBadge trust={plugin.trust} />
              <span className="text-caption text-muted-foreground">
                {t('Version {0}', { 0: plugin.version })}
                {plugin.author ? ` · ${plugin.author}` : ''}
              </span>
            </div>
            {plugin.description && <p className="m-0 text-control text-foreground">{plugin.description}</p>}
            <details className="text-caption text-muted-foreground">
              <summary className="cursor-pointer select-none text-(--text-3)">{t('Source')}</summary>
              <p className="m-0 mt-1 break-all font-mono text-caption text-muted-foreground">
                {plugin.source.location}
                {plugin.source.commit ? ` @ ${plugin.source.commit.slice(0, 12)}` : ''}
                {plugin.source.signedBy ? ` · ${t('signed by {0}', { 0: plugin.source.signedBy })}` : ''}
              </p>
            </details>
          </div>
        </div>
        {plugin.disabledReason && (
          <p role="alert" className="m-0 rounded-(--radius-s) bg-fill px-3 py-2 text-caption text-need">
            {t(plugin.disabledReason)}
          </p>
        )}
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
              onPointerEnter={() => reviews.ahead(updateAsk(plugin))}
              onFocus={() => reviews.ahead(updateAsk(plugin))}
              onClick={() => onReview(updateAsk(plugin))}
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
        {hasUseChoice ? (
          <PluginUsePicker
            value={draftUse}
            onChange={setDraftUse}
            projects={projects}
            loginsOf={loginsOf}
            config={config}
            disabled={busy !== null}
          />
        ) : (
          projects.length > 0 && (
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
          )
        )}
        {parts.length > 0 && (
          <details className="rounded-(--radius-s) bg-fill px-3 py-2">
            <summary className="cursor-pointer select-none text-caption font-medium text-foreground">
              {t('What it added')} ({parts.length})
            </summary>
            <ul className="m-0 mt-1.5 flex list-none flex-col p-0">
              {parts.map((part) => (
                <li key={`${part.kind}:${part.name}`} className="flex h-7 items-center gap-2 text-control">
                  <span className="w-36 flex-none truncate text-muted-foreground">{t(part.kind)}</span>
                  <span className="min-w-0 truncate text-foreground">{part.name}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Dialog>
  )
}
