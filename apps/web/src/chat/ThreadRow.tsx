import { Fragment, type ReactNode } from 'react'
import type { ThreadPlace } from '@ramu/shared/chat/threadRow'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import { providerName } from '@ramu/shared/providers/providers'
import type { StatusKind } from '@ramu/shared/tokens'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ProjectIcon, ProjectTile } from '@/components/project-icon'
import { StatusGlyph } from '@/components/status-glyph'
import { ProviderIcon } from '../models/ProviderIcon'
import { t } from '../i18n'
import { CardTime } from './TranscriptCard'

/** The state word's colour, as the app's own roles. */
export const TONE: Record<ReportTone, string> = {
  good: 'text-ok',
  warn: 'text-need',
  bad: 'text-bad',
  muted: 'text-muted-foreground',
  accent: 'text-[color:light-dark(var(--primary),var(--accent))]',
}

/**
 * One thread in a card, the same row in the "Started a thread" card and in a report: its status glyph, its title on up
 * to two lines with the place line under it (project, then what it runs on), and at the right, in one order, its
 * status, the time and the ⋯ menu. Ongoing threads read at full strength, settled ones quieter. What a card adds
 * (why, delivery, words, buttons) goes under the row as `children`.
 */
export function ThreadRow({
  glyph,
  title,
  ongoing,
  place,
  project,
  status,
  at,
  menu,
  onOpen,
  phase,
  children,
}: {
  glyph: StatusKind
  title: string
  ongoing: boolean
  place: ThreadPlace
  /** The project the place line names, for its icon; without an id the icon is the monogram tile. */
  project?: { id?: string; name: string }
  status: { text: string; tone: ReportTone }
  at?: number
  menu?: ReactNode
  /** Opens the thread, where it is on this host. */
  onOpen?: () => void
  phase?: string
  children?: ReactNode
}) {
  const words = (
    <>
      <span
        className={cn(
          'line-clamp-2 [overflow-wrap:anywhere]',
          ongoing ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground',
        )}
        data-thread-title=""
      >
        {title}
      </span>
      <ThreadPlaceLine place={place} project={project} />
    </>
  )
  return (
    <div className="flex min-w-0 gap-2 px-3 py-2" data-thread-row="" {...(phase ? { 'data-phase': phase } : {})}>
      <span className="grid h-5 w-4 flex-none place-items-center" aria-hidden="true">
        <StatusGlyph status={glyph} label={null} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <div className="flex w-full min-w-0 items-start gap-2 [&>*]:leading-5">
          {onOpen ? (
            <Button
              variant="link"
              className="h-auto min-w-0 flex-1 flex-col items-start gap-0 p-0 text-left whitespace-normal hover:no-underline"
              title={t('Open thread')}
              onClick={onOpen}
            >
              {words}
            </Button>
          ) : (
            <div className="min-w-0 flex-1">{words}</div>
          )}
          <span className={cn('flex-none text-caption font-medium', TONE[status.tone])} data-thread-status="">
            {status.text}
          </span>
          {at !== undefined && <CardTime at={at} />}
          {menu}
        </div>
        {children}
      </div>
    </div>
  )
}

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
function ThreadPlaceLine({ place, project }: { place: ThreadPlace; project?: { id?: string; name: string } }) {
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
