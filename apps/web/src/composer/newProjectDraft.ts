import { t } from '../i18n'

export interface NewProjectDraft {
  name: string
}

export const EMPTY_PROJECT_DRAFT: NewProjectDraft = { name: '' }

/** A named project is registered first, then the first agent thread scaffolds it from the person's prompt. */
export const ramuMakesProject = (draft: NewProjectDraft): boolean => !!draft.name.trim()

/** The agent receives the requested project name, build brief and chosen folder as one task. */
export function newProjectRequest(draft: NewProjectDraft, prompt: string, parent: string | null | undefined): string {
  const name = draft.name.trim()
  const request = name
    ? t('Start a new project named {0}, with the stack you recommend: {1}', { 0: name, 1: prompt })
    : t('Start a new project: {0}', { 0: prompt })
  return name && parent ? `${request}\n\n${t('Put it in {0}.', { 0: parent })}` : request
}
