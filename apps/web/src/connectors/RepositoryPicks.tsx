import { Button } from '@/components/desktop-button'
import { Dropdown } from '../Menu'
import { t } from '../i18n'
import { SETTINGS_CARD_LINE } from '../settings/cards'
import type { RepositoryChoice } from '@ramu/shared/chatRepositories'

/** The repositories a person or a group's people may read, each with Remove, and one to add. */
export function RepositoryPicks({
  name,
  help,
  picked,
  choices,
  disabled,
  onChange,
}: {
  /** Whose they are, for the list's name. */
  name: string
  help: string
  picked: string[]
  choices: RepositoryChoice[]
  disabled: boolean
  onChange: (repositoryId: string, on: boolean) => void
}) {
  const addable = choices.filter(({ id }) => !picked.includes(id))
  return (
    <div className="flex flex-col gap-1" role="group" aria-label={t('Repositories {name} can read', { name })}>
      <div className={SETTINGS_CARD_LINE}>
        <span>
          {t('Repositories to read')}
          <span className="text-muted-foreground"> · {help}</span>
        </span>
        {addable.length > 0 && (
          <Dropdown
            label={t('Add a repository')}
            value=""
            placeholder={t('Add a repository…')}
            disabled={disabled}
            options={addable.map((choice) => ({ value: choice.id, label: choice.name }))}
            onChange={(id) => onChange(id, true)}
          />
        )}
      </div>
      {choices
        .filter(({ id }) => picked.includes(id))
        .map((choice) => (
          <div key={choice.id} className={SETTINGS_CARD_LINE}>
            <span className="min-w-0 flex-1 truncate pl-4">{choice.name}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-label={t('Remove {0}', { 0: choice.name })}
              onClick={() => onChange(choice.id, false)}
            >
              {t('Remove')}
            </Button>
          </div>
        ))}
    </div>
  )
}
