import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PROJECT_TILE_COLORS, projectMonogram, projectTileColor, type ProjectIconInfo } from '@ramu/shared/projectIcon'
import { cn } from 'cn'
import { useResolvedAppearance } from '../appearance'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useHost } from '../workspace/HostProvider'
import { onHostEvent } from '../workspace/workspace'

/** Every project's icon kind on a host, read again when the host says its projects changed. */
export function useProjectIcons(): Record<string, ProjectIconInfo> | undefined {
  const host = useHost()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'projects.icons'),
    queryFn: () => queryInvokerFor(host.id)('projects.icons'),
    // A favicon added or changed in the folder shows within a minute, or when the window comes back.
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  })
  // Every tile listens, so the shared read is marked stale rather than started once per tile.
  useEffect(() => onHostEvent(host.id, 'workspace:changed', () => void refreshProjectIcons(host.id)), [host.id])
  return query.data
}

/** After changing an icon here: every tile for the host reads its icon again. */
export const refreshProjectIcons = (host: string) =>
  queryClient.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'projects.icons') })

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
  const info = useProjectIcons()?.[project.id]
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
  const src = key && image.data?.key === key ? image.data.src : null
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
        background: showImage && loaded === src ? 'var(--hover)' : colors.background,
        color: colors.foreground,
        fontSize: Math.max(7, Math.round(size * (letters.length > 1 ? 0.4 : 0.5))),
        letterSpacing: letters.length > 1 ? '-0.02em' : undefined,
      }}
    >
      {(!showImage || loaded !== src) && letters}
      {showImage && (
        <img
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          className={cn(
            'absolute inset-0 size-full object-contain transition-opacity duration-150',
            loaded === src ? 'opacity-100' : 'opacity-0',
          )}
          onLoad={() => setLoaded(src)}
          onError={() => setFailed(src)}
        />
      )}
    </span>
  )
}
