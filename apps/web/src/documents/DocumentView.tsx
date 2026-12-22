import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { FileCode, FileLock, File as FileIcon } from '@/icons'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/desktop-button'
import { PaneBanner } from '../components/pane-banner'
import type { ImageNavigation } from '../chat/ImageCanvas'
import { t, useLanguage } from '../i18n'
import type { DocumentProps } from './documentProps'
import type { OfficeProblem } from './officeArchive'

// Each viewer brings its own reader, so it is only loaded with the first file of its kind.
const PdfViewer = lazy(() => import('./PdfViewer'))
const WordViewer = lazy(() => import('./WordViewer'))
const SheetViewer = lazy(() => import('./SheetViewer'))

export type DocumentKind = 'pdf' | 'word' | 'sheet' | 'table'

const PROBLEMS: Record<OfficeProblem | 'old', { icon: typeof FileIcon; title: string; body: string }> = {
  broken: {
    icon: FileCode,
    title: 'This file couldn’t be shown',
    body: 'It may be damaged, or not the kind of file its name says. Try opening it in another app.',
  },
  locked: {
    icon: FileLock,
    title: 'This file is locked with a password',
    body: 'Open it in the app it was made with.',
  },
  large: {
    icon: FileIcon,
    title: 'This file is too large to show here',
    body: 'Open it in an app made for it.',
  },
  old: {
    icon: FileIcon,
    title: 'Ramu can’t show this older Office format',
    body: 'Open it in another app, or save it there as .docx or .xlsx to read it here.',
  },
}

/** Why a document is not shown, with the way to open it elsewhere when there is one. */
export function DocumentProblem({
  problem,
  onReveal,
}: {
  problem: OfficeProblem | 'old'
  onReveal?: (() => void) | null
}) {
  useLanguage()
  const { icon: Icon, title, body } = PROBLEMS[problem]
  return (
    <Empty className="flex-1" role="status">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{t(title)}</EmptyTitle>
        <EmptyDescription>{t(body)}</EmptyDescription>
      </EmptyHeader>
      {onReveal && (
        <EmptyContent>
          <Button onClick={onReveal}>{t('Show in folder')}</Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

/**
 * A PDF, Word or Excel file in its viewer. `load` is called for each `revision`; a file that changed on disk replaces
 * the one on screen where it was being read, and one that can no longer be read leaves the last good one up.
 */
export function DocumentView({
  id,
  kind,
  name,
  revision = 0,
  navigation,
  load,
  onError,
  onReveal,
}: {
  /** Names the file: another one starts afresh. */
  id: string
  kind: DocumentKind
  name: string
  revision?: number
  navigation?: ImageNavigation
  load: (signal: AbortSignal, onProgress: (share: number) => void) => Promise<Uint8Array>
  /** The host could not give the file. */
  onError: (error: unknown) => void
  onReveal?: (() => void) | null
}) {
  return <OpenDocument key={id} {...{ kind, name, revision, navigation, load, onError, onReveal }} />
}

function OpenDocument({
  kind,
  name,
  revision,
  navigation,
  load,
  onError,
  onReveal,
}: {
  kind: DocumentKind
  name: string
  revision: number
  navigation?: ImageNavigation
  load: (signal: AbortSignal, onProgress: (share: number) => void) => Promise<Uint8Array>
  onError: (error: unknown) => void
  onReveal?: (() => void) | null
}) {
  useLanguage()
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [share, setShare] = useState(0)
  const [shown, setShown] = useState(false)
  const [problem, setProblem] = useState<OfficeProblem | null>(null)
  const calls = useRef({ load, onError })
  useEffect(() => {
    calls.current = { load, onError }
  })
  useEffect(() => {
    const stop = new AbortController()
    calls.current
      .load(stop.signal, (value) => !stop.signal.aborted && setShare(value))
      .then(
        (value) => {
          if (!stop.signal.aborted) setBytes(value)
        },
        (error: unknown) => {
          if (!stop.signal.aborted) calls.current.onError(error)
        },
      )
    return () => stop.abort()
  }, [revision])
  const onState: DocumentProps['onState'] = (state) => {
    if ('ready' in state) {
      setShown(true)
      setProblem(null)
    } else setProblem(state.problem)
  }
  const props = bytes && { bytes, name, navigation, onState }
  const failed = problem && !shown
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {problem && shown && (
        <PaneBanner tone="warn">
          {t('This file changed and can’t be read right now. This is how it was before.')}
        </PaneBanner>
      )}
      {failed && <DocumentProblem problem={problem} onReveal={onReveal} />}
      {props && (
        // A viewer that could not show its file stays, out of sight, to try again when the file changes.
        <div className={failed ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}>
          <Suspense>
            {kind === 'pdf' ? (
              <PdfViewer {...props} />
            ) : kind === 'word' ? (
              <WordViewer {...props} />
            ) : (
              <SheetViewer {...props} delimited={kind === 'table'} />
            )}
          </Suspense>
        </div>
      )}
      {!shown && !problem && (
        <p
          className="pointer-events-none absolute inset-0 m-0 grid place-items-center text-control text-muted-foreground"
          role="status"
        >
          {share > 0 && share < 1 ? t('Loading… {0}%', { '0': Math.round(share * 100) }) : t('Loading…')}
        </p>
      )}
    </div>
  )
}
