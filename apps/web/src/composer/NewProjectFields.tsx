import { Input } from '@/components/desktop-input'
import { t } from '../i18n'
import { ProjectParentField, type useProjectParent } from '../workspace/ProjectParentField'
import type { NewProjectDraft } from './newProjectDraft'

/** Project name and location. The main composer prompt describes what the agent should build. */
export function NewProjectFields({
  value,
  onChange,
  disabled,
  location,
}: {
  value: NewProjectDraft
  onChange: (value: NewProjectDraft) => void
  disabled: boolean
  location: ReturnType<typeof useProjectParent>
}) {
  const named = !!value.name.trim()
  return (
    <div className="flex flex-wrap items-center gap-2 px-3" role="group" aria-label={t('New project')}>
      <Input
        size="sm"
        className="w-[200px]"
        value={value.name}
        maxLength={100}
        spellCheck={false}
        autoCapitalize="off"
        disabled={disabled}
        aria-label={t('Project name')}
        placeholder={t('Project name (optional)')}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <span className="text-caption text-muted-foreground">
        {named
          ? t('The agent asks what it needs and recommends a stack')
          : t('Leave it empty and the agent asks a few questions first')}
      </span>
      {named && <ProjectParentField location={location} disabled={disabled} />}
    </div>
  )
}
