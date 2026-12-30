import { useState } from 'react'
import { displayName } from '@ramu/shared/browseCatalog'
import type { PluginRemoval, RemovedParts } from '@ramu/shared/pluginRemoval'
import type { MenuEntry } from '../Menu'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { useLeavable } from '../connectors/hostWork'

/** An installed plugin's row menu; without `onRemove` the host cannot remove it. */
export const pluginRowMenu = (name: string, onOpen: (() => void) | undefined, onRemove: (() => void) | undefined) => ({
  label: t('Actions for {name}', { name: displayName(name) }),
  items: [
    ...(onOpen ? [{ key: 'details', label: t('Details'), onSelect: onOpen }] : []),
    ...(onRemove ? [{ key: 'remove', label: t('Remove'), danger: true, onSelect: onRemove }] : []),
  ] satisfies MenuEntry[],
})

function Parts({ title, parts }: { title: string | null; parts: RemovedParts[] }) {
  if (!parts.length) return null
  return (
    <section className="flex flex-col gap-1" aria-label={title ?? undefined}>
      {title && <h4 className="m-0 text-caption font-medium text-(--text-3)">{title}</h4>}
      <ul className="m-0 flex list-none flex-col p-0">
        {parts.map((part) => (
          <li key={part.label} className="flex min-h-7 items-start gap-2 py-0.5 text-control">
            <span className="w-36 flex-none truncate text-muted-foreground">{t(part.label)}</span>
            <span className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">
              {(part.words ? part.names.map((name) => t(name)) : part.names).join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Removing a plugin: every part that goes, by name, the command Claude Code runs for one of its own, and what stays
 * when a project or an organisation keeps it. A removal that fails says why and is tried again from here.
 */
export function PluginRemoveDialog({
  removal,
  onDone,
  onCancel,
}: {
  removal: PluginRemoval
  /** `shown` is false when the dialog was closed before the plugin was gone. */
  onDone: (shown: boolean) => void
  onCancel: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const leavable = useLeavable()
  const [error, setError] = useState<string | null>(null)
  const { claudeCode, blocked } = removal
  const remove = () => {
    if (busy) return
    setBusy(true)
    setError(null)
    invoke(removal.method, removal.target).then(
      () => onDone(leavable.open()),
      (reason: unknown) => {
        if (leavable.failedLater(reason)) return
        setBusy(false)
        setError(errorText(reason))
      },
    )
  }
  const name = displayName(removal.name)
  return (
    <Dialog
      title={blocked ? t('{name} cannot be removed here', { name }) : t('Remove {name}?', { name })}
      confirmLabel={blocked ? t('Done') : busy ? t('Removing…') : error ? t('Try again') : t('Remove')}
      cancellable={!blocked}
      danger={!blocked}
      busy={busy}
      leavable
      error={error}
      onConfirm={blocked ? onCancel : remove}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-3">
        <Parts title={claudeCode ? t('From Claude Code') : null} parts={removal.claude} />
        <Parts title={claudeCode ? t('From other providers') : null} parts={removal.ramu} />
        {removal.keys && (
          <p className="m-0 text-control text-foreground">{t('The keys and sign-ins saved for it are deleted.')}</p>
        )}
        {claudeCode?.command && (
          <p className="m-0 text-caption text-muted-foreground">
            {t('Runs on this host:')} <code className="[overflow-wrap:anywhere]">{claudeCode.command}</code>
          </p>
        )}
        {claudeCode?.managed && (
          <p className="m-0 text-control text-foreground">
            {t('Your organisation added it to Claude Code, so it stays there.')}
          </p>
        )}
        {!!claudeCode?.projects.length && (
          <section className="flex flex-col gap-1">
            <p className="m-0 text-control text-foreground">
              {t(
                'It stays in Claude Code for these repositories. To remove it from one, run its command in that folder.',
              )}
            </p>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {claudeCode.projects.map((project) => (
                <li key={project.command + project.path} className="flex flex-col text-caption text-muted-foreground">
                  <span className="[overflow-wrap:anywhere]">{project.path}</span>
                  <code className="[overflow-wrap:anywhere]">{project.command}</code>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!blocked && (
          <p className="m-0 text-caption text-muted-foreground">{t('Running threads lose it at their next turn.')}</p>
        )}
      </div>
    </Dialog>
  )
}
