import { useEffect, useState } from 'react'
import type { InstalledPlugin } from '@ramu/shared/plugins'
import { exportThemePackage, type RamuTheme } from '@ramu/shared/theme'
import { Dialog } from '../Menu'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { PluginPublish } from '../plugins/PluginPublish'
import { useSettingsInvoke } from '../settings/SettingsScope'
import { themeImagesFor } from './backdrop'

function base64(bytes: Uint8Array) {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

/**
 * **Publish…** on a theme the person made: the host lays it out as a theme-only plugin in `~/Ramu Plugins`, installs it
 * as a Development plugin, and the same Publish flow as a plugin's card runs here.
 */
export function PublishTheme({ theme, onClose }: { theme: RamuTheme; onClose: () => void }) {
  const invoke = useSettingsInvoke()
  const [plugin, setPlugin] = useState<InstalledPlugin | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void (async () => {
      const bytes = await exportThemePackage(theme, await themeImagesFor(theme))
      const made = await invoke('plugins.fromTheme', base64(bytes))
      if (current) setPlugin(made)
    })().catch((cause: unknown) => current && setError(errorText(cause)))
    return () => {
      current = false
    }
  }, [theme, invoke])
  const reload = () =>
    void invoke('plugins.list').then(
      (list) => setPlugin((made) => list.find((entry) => entry.id === made?.id) ?? made),
      (cause: unknown) => setError(errorText(cause)),
    )
  return (
    <Dialog
      title={t('Publish {0}', { '0': theme.name })}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
      error={error}
    >
      <div className="flex flex-col gap-3 text-control">
        {plugin ? (
          <>
            <p className="m-0 text-caption text-muted-foreground">
              {t(
                'Ramu made it into the {0} plugin in your Ramu Plugins folder. It has only a theme and runs no code, so its review is light.',
                { '0': plugin.name },
              )}
            </p>
            <PluginPublish plugin={plugin} onChanged={reload} />
          </>
        ) : (
          !error && <p className="m-0 text-caption text-muted-foreground">{t('Making it into a plugin…')}</p>
        )}
      </div>
    </Dialog>
  )
}
