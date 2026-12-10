// A routine started by a new issue or pull request: which ones start a run, chosen in the routine editor.
import { useState } from 'react'
import { Input } from '@/components/desktop-input'
import type { ForgeTrigger } from '@ramu/shared/types'
import { Checkbox } from '@/components/desktop-checkbox'
import { t, useLanguage } from '../i18n'
import { splitList } from './routineForm'

export function ForgeTriggerFields({
  rule,
  onRule,
  repos,
}: {
  rule: ForgeTrigger
  onRule: (rule: ForgeTrigger) => void
  /** The project's repositories on GitHub (`owner/repo`); null while they are being looked up. */
  repos: string[] | null
}) {
  useLanguage()
  // Typed as text so a trailing comma survives while the next label is written.
  const [labels, setLabels] = useState(rule.labels.join(', '))
  const issues = rule.event === 'issue-opened'
  return (
    <>
      {repos !== null && (
        <p
          className={`routine-wide col-span-full m-0 small text-caption ${repos.length ? 'muted text-muted-foreground' : 'text-bad'}`}
          role={repos.length ? undefined : 'alert'}
        >
          {repos.length
            ? t('Ramu looks at {0} every minute or two. Items opened before you save never start a run.', {
                0: repos.join(', '),
              })
            : t('This project has no repository on GitHub, so nothing can start this routine.')}
        </p>
      )}
      <label className="routine-wide col-span-full">
        {t('Only with one of these labels')}
        <Input
          value={labels}
          maxLength={2000}
          placeholder={t('Any label')}
          onChange={(event) => {
            setLabels(event.target.value)
            onRule({ ...rule, labels: splitList(event.target.value).slice(0, 20) })
          }}
        />
        <span className="muted text-muted-foreground small text-caption">
          {t('Separate labels with commas. A label added after the item was opened does not count.')}
        </span>
      </label>
      <div className="routine-wide col-span-full flex flex-wrap gap-x-4 gap-y-2 [&_label]:flex-row [&_label]:items-center">
        <label>
          <Checkbox
            checked={rule.skipOwn}
            onCheckedChange={(checked) => onRule({ ...rule, skipOwn: checked === true })}
          />
          {issues ? t('Skip issues I opened') : t('Skip pull requests I opened')}
        </label>
        {!issues && (
          <label>
            <Checkbox
              checked={rule.skipDrafts}
              onCheckedChange={(checked) => onRule({ ...rule, skipDrafts: checked === true })}
            />
            {t('Skip draft pull requests')}
          </label>
        )}
      </div>
    </>
  )
}
