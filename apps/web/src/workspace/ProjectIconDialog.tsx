import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  PROJECT_ICON_MAX_BYTES,
  PROJECT_ICON_MIMES,
  PROJECT_ICON_UPLOAD_SIDE,
  type ProjectIconChoice,
  type ProjectIconMime,
} from '@ramu/shared/projectIcon'
import type { Project } from '@ramu/shared/types'
import { Image } from '@/icons'
import { cn } from 'cn'
import { Button } from '../components/desktop-button'
import { ProjectIcon, ProjectTile, refreshProjectIcons, useProjectIcons } from '../components/project-icon'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { Dialog } from '../Menu'
import { useHost } from './HostProvider'
import { errorText } from './TaskPane'

const readAs = (file: Blob, as: 'dataUrl' | 'text') =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error(t('The image could not be read.')))
    if (as === 'dataUrl') reader.readAsDataURL(file)
    else reader.readAsText(file)
  })

/**
 * A picked image as an icon upload. An SVG goes as it is; a photo or a large PNG is cropped to its center square and
 * scaled to {@link PROJECT_ICON_UPLOAD_SIDE} pixels first, so any picture fits the host's size bound.
 */
export async function iconUpload(file: File): Promise<Extract<ProjectIconChoice, { kind: 'upload' }>> {
  if (file.type === 'image/svg+xml') {
    if (file.size > PROJECT_ICON_MAX_BYTES) throw new Error(t('This image is too large for an icon.'))
    const url = await readAs(file, 'dataUrl')
    return { kind: 'upload', mime: 'image/svg+xml', data: url.slice(url.indexOf(',') + 1) }
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(t('Choose a PNG, JPEG, WebP, GIF or SVG image.'))
  })
  const side = Math.min(bitmap.width, bitmap.height)
  const target = Math.min(side, PROJECT_ICON_UPLOAD_SIDE)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = target
  canvas
    .getContext('2d')!
    .drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, target, target)
  bitmap.close()
  const url = canvas.toDataURL('image/png')
  return { kind: 'upload', mime: 'image/png' satisfies ProjectIconMime, data: url.slice(url.indexOf(',') + 1) }
}

/**
 * **Change icon…**: the images found in the project to pick from, any image from this computer, the detected icon or
 * the project's initials. The choice is saved on the host, so every device shows it.
 */
export function ProjectIconDialog({
  project,
  readOnly,
  onClose,
}: {
  project: Project
  readOnly: boolean
  onClose: () => void
}) {
  useLanguage()
  const host = useHost()
  const info = useProjectIcons()?.[project.id]
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const candidates = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'projects.iconCandidates', project.id),
    queryFn: () => queryInvokerFor(host.id)('projects.iconCandidates', project.id),
    staleTime: 10_000,
    retry: false,
  })

  const choose = async (choice: ProjectIconChoice | Promise<ProjectIconChoice>) => {
    if (readOnly) return
    setBusy(true)
    setError(null)
    try {
      await host.invoke('projects.setIcon', project.id, await choice)
      await refreshProjectIcons(host.id)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const current = info?.source === 'custom' ? null : info?.path
  const status =
    info?.source === 'custom'
      ? t('Using an image you chose.')
      : info?.source === 'detected'
        ? t('Using {0} from the repository.', { 0: info.path ?? '' })
        : info?.source === 'initials'
          ? t('Using the repository’s initials.')
          : t('No icon found in the repository, so its initials show.')

  return (
    <Dialog
      title={t('Change icon')}
      confirmLabel={t('Done')}
      cancellable={false}
      busy={busy}
      error={error}
      onConfirm={onClose}
      onCancel={onClose}
    >
      <div className="flex items-center gap-3 pb-3">
        <ProjectIcon project={project} size={48} />
        <div className="min-w-0">
          <div className="truncate font-medium text-foreground">{project.name}</div>
          <p className="m-0! text-caption">{status}</p>
        </div>
      </div>
      {!!candidates.data?.length && (
        <>
          <div className="pb-1.5 text-caption font-medium">{t('Found in the repository')}</div>
          <div role="list" className="flex flex-wrap gap-1.5 pb-3">
            {candidates.data.map((candidate) => (
              <Button
                key={candidate.path}
                role="listitem"
                variant="ghost"
                size="icon-lg"
                title={candidate.path}
                aria-label={t('Use {0}', { 0: candidate.path })}
                aria-pressed={info?.source === 'detected' && current === candidate.path}
                disabled={readOnly || busy}
                className={cn(
                  'size-11 p-1',
                  info?.source === 'detected' && current === candidate.path && 'ring-2 ring-brand',
                )}
                onClick={() =>
                  void choose(
                    candidate === candidates.data[0] ? { kind: 'detected' } : { kind: 'file', path: candidate.path },
                  )
                }
              >
                <ProjectTile name={project.name} src={candidate.src} size={32} />
              </Button>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={readOnly || busy} onClick={() => input.current?.click()}>
          <Image size={14} /> {t('Choose an image…')}
        </Button>
        <Button
          variant="ghost"
          disabled={readOnly || busy || info?.source === 'detected' || info?.source === 'none'}
          onClick={() => void choose({ kind: 'detected' })}
        >
          {t('Use detected icon')}
        </Button>
        <Button
          variant="ghost"
          disabled={readOnly || busy || info?.source === 'initials'}
          onClick={() => void choose({ kind: 'initials' })}
        >
          {t('Use initials')}
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept={PROJECT_ICON_MIMES.join(',')}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void choose(iconUpload(file))
        }}
      />
    </Dialog>
  )
}
