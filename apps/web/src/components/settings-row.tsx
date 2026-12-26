import { SettingsField, SettingsFieldNotice, SettingTitleHosts } from '../settings/SettingsScope'
import { SettingsDraftContext, useSettingsField } from '../settings/settingsField'
import { catalogEntryFor } from '@ramu/shared/settingsCatalog'
import { sameValue } from '@ramu/shared/settingsCompatibility'
import { Children, createContext, useContext, type ComponentProps, type ReactNode } from 'react'
import { cn } from 'cn'
import { Pill } from './tone'
import { Field } from '@/components/ui/field'
import { Button } from './desktop-button'
import { t } from '../i18n'

/** The setting a row edits, so its title can show where that setting stands on each host. */
const RowSetting = createContext<string | undefined>(undefined)

/** A native Field with the card row layout shared by desktop Settings. */
export function SettingsRow({
  className,
  setting,
  children,
  ...props
}: ComponentProps<typeof Field> & { setting?: string }) {
  const cells = Children.toArray(children)
  if (setting && cells.length)
    cells[0] = (
      <span key="label">
        {cells[0]}
        <SettingsFieldNotice path={setting} />
      </span>
    )
  const row = (
    <Field
      orientation="horizontal"
      className={cn(
        'settings-row group/settings-row',
        '[&_>_span:first-child]:min-w-0 [&_strong]:font-medium [&_>_span:first-child_.block]:leading-[1.4]',
        '[&_>_span:first-child_.block]:max-w-[560px] [&_>_span:first-child_.block]:mt-0.5 [&_.dropdown-trigger]:max-w-[230px] [&_.dropdown-trigger]:flex-none',
        "[&_[data-slot='input']]:w-[230px] [&_[data-slot='input']]:flex-none [&_input:not([type='checkbox'])]:w-[230px] [&_input:not([type='checkbox'])]:flex-none",
        // Rows next to each other form one card: label and help on the left, the control on the right, a hairline
        // between rows and the card's radius on its first and last.
        '[&:first-child]:rounded-t-(--radius-m) [:not(.settings-row)_+_&]:rounded-t-(--radius-m)',
        '[&:not(:has(+_.settings-row))]:rounded-b-(--radius-m) [&:not(:has(+_.settings-row))]:border-b-transparent [&:not(:has(+_.settings-row))]:mb-4',
        '[&.settings-stack]:flex-col [&.settings-stack]:items-stretch [&.settings-stack]:gap-2',
        '[&.settings-stack_textarea]:w-full [&.settings-stack_textarea]:resize-y flex justify-between',
        'min-h-12 gap-6 border-b border-line bg-fill px-4 py-3 items-center',
        className,
      )}
      {...props}
    >
      {cells}
    </Field>
  )
  return setting ? (
    <RowSetting.Provider value={setting}>
      <SettingsField path={setting} compact>
        {row}
      </SettingsField>
    </RowSetting.Provider>
  ) : (
    row
  )
}

/**
 * A row's title; in a row with a `setting`, followed on its line by where that setting stands on each host, a "New
 * threads" tag when a change reaches only threads that start after it, and Reset while it differs from its default.
 */
export function SettingsTitle({ children }: { children: ReactNode }) {
  const setting = useContext(RowSetting)
  return (
    <>
      <strong>{children}</strong>
      {setting && <SettingTitleHosts path={setting} />}
      {setting && catalogEntryFor(setting)?.newThreads && (
        <Pill className="ml-1.5 align-middle">{t('New threads')}</Pill>
      )}
      {setting && <RowReset path={setting} />}
    </>
  )
}

/**
 * Puts one setting back to the default its host advertises, saved at once with Undo like any change. It shows while the
 * row is pointed at or focused. A switch has no Reset: flipping it is the same single step.
 */
function RowReset({ path }: { path: string }) {
  const draft = useContext(SettingsDraftContext)
  const field = useSettingsField()
  if (!draft || field?.disabled) return null
  const fallback = draft.defaultOf(path)
  const value = draft.value(path)
  if (fallback === undefined || typeof value === 'boolean' || sameValue(value, fallback)) return null
  const title = catalogEntryFor(path)?.title
  return (
    <Button
      variant="ghost"
      size="xs"
      className="-my-1 ml-1 align-middle font-normal opacity-0 group-focus-within/settings-row:opacity-100 group-hover/settings-row:opacity-100 [@media(hover:none)]:opacity-100"
      aria-label={title ? t('Reset {0} to its default', { 0: t(title) }) : undefined}
      onClick={() => draft.reset(path)}
    >
      {t('Reset')}
    </Button>
  )
}

export function SettingsLabel({ title, help, icon }: { title: string; help?: string; icon?: ReactNode }) {
  return (
    <span>
      {icon ? (
        <span className="inline-flex items-center gap-1.5">
          {icon}
          <SettingsTitle>{title}</SettingsTitle>
        </span>
      ) : (
        <SettingsTitle>{title}</SettingsTitle>
      )}
      {help && <span className="muted text-muted-foreground block small text-caption">{help}</span>}
    </span>
  )
}

export function SettingsGroupTitle({ className, ...props }: ComponentProps<'h4'>) {
  return (
    <h4
      className={cn('settings-group-title m-[4px_0_10px] text-caption font-medium text-muted-foreground', className)}
      {...props}
    />
  )
}
