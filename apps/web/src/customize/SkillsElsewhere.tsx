import { useEffect, useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { SKILL_IMPORT_NAMES } from '@ramu/shared/memoryImport'
import type { ImportableSkill } from '@ramu/shared/types'
import { RowButton } from '@/components/row-button'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { Quiet } from './parts'

/** Skills the person has in other agents on this host; choosing one opens its install review. */
export function SkillsElsewhere({
  have,
  busy,
  error,
  onChoose,
  onCancel,
}: {
  /** Names already in Ramu, which are not offered again. */
  have: ReadonlySet<string>
  /** The folder of the skill being prepared for review, or another action's key. */
  busy: string | null
  error: string | null
  onChoose: (skill: ImportableSkill) => void
  onCancel: () => void
}) {
  useLanguage()
  const { invoke } = useHost()
  const [skills, setSkills] = useState<ImportableSkill[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    invoke('skills.importable').then(setSkills, (reason) =>
      setFailed(
        errorText(reason).includes('Unknown method')
          ? t('Update this host to bring over skills from other tools.')
          : errorText(reason),
      ),
    )
  }, [invoke])
  const offered = skills?.filter((skill) => !have.has(skill.name))
  return (
    <Dialog
      title={t('Skills in your other agents')}
      confirmLabel={t('Done')}
      cancellable={false}
      busy={busy !== null}
      error={failed ?? error}
      onConfirm={onCancel}
      onCancel={onCancel}
    >
      <div className="flex min-w-0 flex-col gap-1">
        {!offered ? (
          failed ? null : (
            <Quiet>{t('Looking for skills…')}</Quiet>
          )
        ) : offered.length ? (
          offered.map((skill) => (
            <RowButton key={skill.path} disabled={busy !== null} onClick={() => onChoose(skill)}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-foreground">{skill.name}</span>
                <span className="truncate text-caption text-muted-foreground" title={skill.path}>
                  {`${SKILL_IMPORT_NAMES[skill.tool]} · ${skill.description}`}
                </span>
              </span>
              {busy === skill.path ? (
                <RefreshCw size={13} className="animate-spin" aria-hidden />
              ) : (
                <ChevronRight size={14} aria-hidden />
              )}
            </RowButton>
          ))
        ) : (
          <Quiet>
            {t(
              'No skills of yours to bring over from Hermes, OpenClaw, Claude Code, Codex, Gemini CLI, OpenCode or Cursor. Skills already in Ramu, and ones that came with an agent, are not listed.',
            )}
          </Quiet>
        )}
      </div>
    </Dialog>
  )
}
