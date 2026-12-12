import { useEffect, useState } from 'react'
import { templateRoutineInput, type RoutineTemplate } from '@ramu/shared/routineTemplates'
import { systemTimezone } from '@ramu/shared/workspace/timezone'
import type { Routine } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Dialog } from '../Menu'
import { useModelSets } from '../models/ModelSets'
import { invokerFor } from '../ipc'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { displayName, ExtensionGrid, ExtensionItem, Quiet } from '../connectors/parts'
import { TrustBadge } from '../plugins/TrustBadge'

/**
 * Ready-made routines, Ramu's own and those installed plugins bring: each added in one click with the default agent,
 * then edited like any other. A template's own text is translated when it is Ramu's; a plugin's reads as its author wrote it.
 */
export function RoutineTemplates({
  host,
  onAdded,
  onClose,
}: {
  host: string
  onAdded: (routine: Routine) => void
  onClose: () => void
}) {
  useLanguage()
  const invoke = invokerFor(host)
  const { initialSettings } = useModelSets()
  const [templates, setTemplates] = useState<RoutineTemplate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    invoke('routines.templates').then(setTemplates, (reason) => {
      setTemplates([])
      setError(errorText(reason))
    })
  }, [invoke])
  const words = (template: RoutineTemplate, text: string) => (template.from.kind === 'ramu' ? t(text) : text)
  const add = (template: RoutineTemplate) => {
    setBusy(template.id)
    setError(null)
    const input = templateRoutineInput(template, initialSettings, systemTimezone(), null)
    invoke('routines.save', { ...input, name: words(template, template.name) }).then(onAdded, (reason) => {
      setBusy(null)
      setError(errorText(reason))
    })
  }
  return (
    <Dialog
      title={t('Routine templates')}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-2">
        <p className="m-0 text-control text-muted-foreground">
          {t('Add one and change its schedule, project or agent afterwards.')}
        </p>
        {error && <Quiet alert>{error}</Quiet>}
        {templates === null ? (
          <Quiet>{t('Loading…')}</Quiet>
        ) : templates.length === 0 ? (
          <Quiet>{t('No templates yet. Plugins you install in Customize → Browse can add some.')}</Quiet>
        ) : (
          <ExtensionGrid label={t('Routine templates')}>
            {templates.map((template) => (
              <ExtensionItem
                key={template.id}
                name={template.from.kind === 'plugin' ? template.from.name : 'ramu'}
                title={words(template, template.name)}
                subtitle={[
                  words(template, template.description),
                  template.connectors.length
                    ? t('Needs {0}', { 0: template.connectors.map(displayName).join(', ') })
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                badge={template.from.kind === 'plugin' ? <TrustBadge trust={template.from.trust} /> : undefined}
                action={
                  <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => add(template)}>
                    {t('Add')}
                  </Button>
                }
              />
            ))}
          </ExtensionGrid>
        )}
      </div>
    </Dialog>
  )
}
