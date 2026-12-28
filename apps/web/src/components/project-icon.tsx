import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PROJECT_TILE_COLORS, projectMonogram, projectTileColor, type ProjectIconInfo } from '@ramu/shared/projectIcon'
import { cn } from 'cn'
import { useResolvedAppearance } from '../appearance'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'
import {
  decodeProjectIcon,
  isPainted,
  markPainted,
  projectIconSrc,
  projectIconsVersion,
  rememberProjectIcon,
  subscribeProjectIcons,
} from './projectIconCache'

/** Every project's icon kind on a host, read again when the host says its projects changed. */
export function useProjectIcons(): Record<string, ProjectIconInfo> | undefined {
  const host = useHost()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'projects.icons'),
    queryFn: () => queryInvokerFor(host.id)('projects.icons'),
    // Read again on every workspace change below; a favicon edited while nothing else changes shows when the window
    // comes back. The host checks its folders cheaply, so this needs no timer of its own.
    staleTime: 60_000,
    retry: false,
  })
  // Every tile listens; `refreshProjectIcons` makes one read of what they all heard.
  useEffect(
    () =>
      onHostEvent(host.id, 'workspace:changed', (change) => {
        // A thread's own row changing never changes a project's icon.
        if (change?.scope !== 'threads') void refreshProjectIcons(host.id)
      }),
    [host.id],
  )
  return query.data
}

const refreshing = new Map<string, Promise<void>>()
/**
 * After a change, every tile for the host reads its icon again: one read, however many tiles heard of the same change.
 */
export function refreshProjectIcons(host: string): Promise<void> {
  let refresh = refreshing.get(host)
  if (!refresh) {
    refresh = Promise.resolve().then(() => {
      refreshing.delete(host)
      return queryClient.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'projects.icons') })
    })
    refreshing.set(host, refresh)
  }
  return refresh
}

/** The monogram tile's colors for a name, in the theme on screen. */
export function useTileColors(name: string) {
  const appearance = useResolvedAppearance()
  return PROJECT_TILE_COLORS[projectTileColor(name)]![appearance === 'light' ? 'light' : 'dark']
}

/**
 * A project's icon: its chosen or detected image, else a monogram tile in a color of its own. The box is reserved and
 * the monogram shows until the image has loaded, so nothing moves.
 */
export function ProjectIcon({
  project,
  size = 16,
  className,
}: {
  project: { id: string; name: string }
  size?: number
  className?: string
}) {
  const host = useHost()
  const icons = useProjectIcons()
  const info = icons?.[project.id]
  const key = info && (info.source === 'custom' || info.source === 'detected') ? info.key : ''
  const image = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'projects.icon', project.id, key),
    queryFn: () => queryInvokerFor(host.id)('projects.icon', project.id),
    enabled: !!key,
    // The key changes with the image, so one read lasts until it does.
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  })
  useSyncExternalStore(subscribeProjectIcons, projectIconsVersion, projectIconsVersion)
  const fresh = key && image.data?.key === key ? image.data.src : null
  useEffect(() => {
    if (fresh) decodeProjectIcon(fresh)
  }, [fresh])
  const src = projectIconSrc({ host: host.id, project: project.id, known: !!icons, hasImage: !!key, fresh })
  // Only what has been drawn is remembered, so a tile mounting later starts from an image it can show at once.
  useEffect(() => {
    if (icons && (!key || (src && isPainted(src)))) rememberProjectIcon(host.id, project.id, key ? src : null)
  })
  return <ProjectTile name={project.name} src={src} size={size} className={className} />
}

/** The tile itself, for an image already at hand (the icon picker's choices) or none. */
export function ProjectTile({
  name,
  src,
  size = 16,
  className,
}: {
  name: string
  src: string | null
  size?: number
  className?: string
}) {
  const colors = useTileColors(name)
  const [loaded, setLoaded] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = !!src && failed !== src
  // An image this window has decoded before draws on the first paint, with no monogram or fade in between.
  const ready = showImage && (loaded === src || isPainted(src))
  const letters = projectMonogram(name)
  return (
    <span
      aria-hidden
      data-project-icon=""
      className={cn(
        'relative inline-flex flex-none items-center justify-center overflow-hidden font-semibold leading-none select-none',
        className,
      )}
      style={{
        width: size,
        height: size,
        // A rounded square, its corner growing with the tile as app icons' do.
        borderRadius: Math.max(3, Math.round(size * 0.24)),
        background: ready ? 'var(--hover)' : colors.background,
        color: colors.foreground,
        fontSize: Math.max(7, Math.round(size * (letters.length > 1 ? 0.4 : 0.5))),
        letterSpacing: letters.length > 1 ? '-0.02em' : undefined,
      }}
    >
      {!ready && letters}
      {showImage && (
        <img
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          className={cn(
            'absolute inset-0 size-full object-contain transition-opacity duration-150',
            ready ? 'opacity-100' : 'opacity-0',
          )}
          onLoad={() => {
            markPainted(src)
            setLoaded(src)
          }}
          onError={() => setFailed(src)}
        />
      )}
    </span>
  )
}
