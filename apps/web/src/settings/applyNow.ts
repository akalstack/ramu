import { notify } from '@/components/app-toaster'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import type { SettingSchema } from '@ramu/shared/settingsCompatibility'
import { TOAST_MS } from '../chat/notificationCenter'
import { errorText } from '../lib/errors'
import { t } from '../i18n'

/**
 * Settings chosen from a list of times rather than typed: their schema is a pattern, so the type alone does not say
 * they are a choice.
 */
const TIME_CHOICES = new Set(['morningBrief', 'notifications.quietHours.start', 'notifications.quietHours.end'])

/**
 * Whether a setting is a switch or a choice, which applies the moment it changes. Typed text, numbers and lists with
 * their own editor wait for Save, so a half-typed value is never written.
 */
export function appliesAtOnce(path: string, schema: SettingSchema | undefined): boolean {
  if (!schema || path.startsWith('$')) return false
  if (TIME_CHOICES.has(path)) return true
  if (schema.type === 'boolean' || Array.isArray(schema.enum)) return true
  return schema.type === 'array' && Array.isArray(schema.items?.enum)
}

/** A setting's name as its row shows it, for the toast that says it changed. */
const settingName = (path: string) => {
  const title = catalogEntryFor(path)?.title
  return title ? t(title) : null
}

/**
 * Makes a change that is already saved undoable for a few seconds: `change` saves it and returns how to put it back.
 * `undone` runs after Undo, so a screen still open can show the old value again.
 */
export async function changeWithUndo(
  title: string,
  change: () => Promise<() => Promise<void>>,
  undone?: () => void,
): Promise<void> {
  const undo = await change()
  notify.add({
    timeout: TOAST_MS.info,
    title,
    actionProps: {
      children: t('Undo'),
      onClick: () =>
        void undo()
          .then(() => undone?.())
          // A toast rather than the error list, which needs the workspace this module stays free of.
          .catch((reason: unknown) => notify.add({ type: 'error', title: errorText(reason), timeout: TOAST_MS.error })),
    },
  })
}

/** "Morning brief changed", or a plain line when the change has no single name. */
export function changedTitle(paths: readonly string[]): string {
  const name = paths.length === 1 ? settingName(paths[0]!) : null
  return name ? t('{0} changed', { 0: name }) : t('Settings changed')
}
