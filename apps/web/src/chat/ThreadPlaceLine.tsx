import { Fragment, type ReactNode } from 'react'
import type { ThreadPlace } from '@ramu/shared/chat/threadRow'
import { providerName } from '@ramu/shared/providers/providers'
import { ProjectIcon, ProjectTile } from '@/components/project-icon'
import { ProviderIcon } from '../models/ProviderIcon'
import { t } from '../i18n'

/** A thread's provider mark beside the words that name its model or provider. */
function ProviderMark({ provider, words }: { provider: NonNullable<ThreadPlace['provider']>; words: string }) {
  return (
    <span title={providerName(provider)}>
      <ProviderIcon provider={provider} size={12} className="mr-1 inline-block align-[-2px]" />
      {words}
    </span>
  )
}

/** The place line: the project's icon and name, then the provider's mark and the model, where it runs and the branch. */
export function ThreadPlaceLine({ place, project }: { place: ThreadPlace; project?: { id?: string; name: string } }) {
  const parts: ReactNode[] = [
    place.project && project ? (
      <span key="project" className="inline-flex max-w-full items-center gap-1 align-bottom" data-thread-project="">
        {project.id ? (
          <ProjectIcon project={{ id: project.id, name: project.name }} size={12} className="flex-none" />
        ) : (
          <ProjectTile name={project.name} src={null} size={12} className="flex-none" />
        )}
        <span className="truncate">{place.project}</span>
      </span>
    ) : (
      place.project
    ),
    place.provider && place.model ? (
      <ProviderMark key="model" provider={place.provider} words={place.model} />
    ) : (
      place.model
    ),
    place.login ? t('Login: {0}', { 0: place.login }) : '',
    place.host ? t('on {0}', { '0': place.host }) : '',
    place.branch ? (
      <span key="branch" className="font-mono">
        {place.branch}
      </span>
    ) : (
      ''
    ),
  ].filter(Boolean)
  if (!parts.length) return null
  return (
    <span className="block max-w-full truncate text-caption font-normal text-muted-foreground" data-thread-place="">
      {parts.map((part, at) => (
        <Fragment key={at}>
          {at ? ' · ' : ''}
          {part}
        </Fragment>
      ))}
    </span>
  )
}
