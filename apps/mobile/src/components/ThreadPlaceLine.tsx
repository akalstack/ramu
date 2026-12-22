import { Fragment, type ReactNode } from 'react'
import { View } from 'react-native'
import { threadPlace, type ThreadPlace } from '@ramu/shared/chat/threadRow'
import { NO_PROJECT, type AgentProvider, type ReasoningEffort, type ReportDelivery } from '@ramu/shared/types'
import { useSay } from '../i18n'
import { useStoreValue } from '../runtime/store'
import { providerNames, type Chat } from '../runtime/types'
import { font, space } from '../theme'
import { ProviderIcon } from './Logos'
import { ProjectIcon, ProjectTile } from './ProjectIcon'
import { T } from './ui'

/** The project a place line names: a local thread's own (with an id, for its icon), or only a name from another host. */
interface PlaceProject {
  id?: string
  name: string
  computerId: string
}

/**
 * The place line's inputs for a thread: its project (the store's for a thread on this host, else just the name it was
 * reported with) and what it runs on. Where the chat is a project's own thread, that same project is left out.
 */
export function useThreadPlace(input: {
  live: Pick<Chat, 'projectId' | 'computerId'> | undefined
  computerId: string
  name: string
  provider?: AgentProvider
  model?: string
  effort?: ReasoningEffort | string | null
  login?: string
  projectName?: string
  host?: string
  branch?: string
  delivery?: ReportDelivery | null
  here: Pick<Chat, 'projectId'>
}) {
  const say = useSay()
  const found = useStoreValue((store) =>
    input.live && input.live.projectId !== NO_PROJECT
      ? store.projects.find((p) => p.computerId === input.computerId && p.id === input.live!.projectId)
      : undefined,
  )
  const named = found?.name ?? input.projectName
  const project: PlaceProject | undefined = named
    ? { ...(found ? { id: found.id } : {}), name: named, computerId: input.computerId }
    : undefined
  const place = threadPlace(
    {
      name: input.name,
      ...(project ? { project } : {}),
      here: input.here,
      provider: input.provider,
      model: input.model,
      effort: input.effort as ReasoningEffort | null | undefined,
      login: input.login,
      host: input.host,
      branch: input.branch,
      delivery: input.delivery,
    },
    say,
  )
  return { place, project }
}

/** The place line: the project's icon and name, then the provider's mark and the model, where it runs and the branch. */
export function ThreadPlaceLine({ place, project }: { place: ThreadPlace; project?: PlaceProject }) {
  const say = useSay()
  const parts: ReactNode[] = [
    place.project && project ? (
      <View key="project" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' }}>
        {project.id ? (
          <ProjectIcon project={{ id: project.id, name: project.name, computerId: project.computerId }} size={12} />
        ) : (
          <ProjectTile name={project.name} src={null} size={12} />
        )}
        <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {place.project}
        </T>
      </View>
    ) : null,
    place.provider && place.model ? (
      <View
        key="model"
        accessible
        accessibilityLabel={providerNames[place.provider]}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}
      >
        <ProviderIcon provider={place.provider} size={12} />
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {place.model}
        </T>
      </View>
    ) : place.model ? (
      <T key="model" size={font.caption} tone="text2" numberOfLines={1}>
        {place.model}
      </T>
    ) : null,
    place.login ? <PlaceWords key="login">{say('Login: {0}', { 0: place.login })}</PlaceWords> : null,
    place.host ? <PlaceWords key="host">{say('on {0}', { '0': place.host })}</PlaceWords> : null,
    place.branch ? (
      <T key="branch" size={font.caption} tone="text2" mono numberOfLines={1} style={{ flexShrink: 1 }}>
        {place.branch}
      </T>
    ) : null,
  ].filter(Boolean)
  if (!parts.length) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs }}>
      {parts.map((part, at) => (
        <Fragment key={at}>
          {at ? (
            <T size={font.caption} tone="text2">
              ·
            </T>
          ) : null}
          {part}
        </Fragment>
      ))}
    </View>
  )
}

function PlaceWords({ children }: { children: string }) {
  return (
    <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
      {children}
    </T>
  )
}
