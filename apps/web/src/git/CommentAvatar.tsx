import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bot } from '@/icons'
import { avatarInitials } from '@ramu/shared/pullRequestPeople'
import { cn } from 'cn'
import { useHost } from '../workspace/HostProvider'

/**
 * A comment author's picture, fetched through the host (devices never load it from the service), or their initials on
 * a neutral disc while it loads, where the service needs a sign-in for it, or when it has none. A bot without a
 * picture shows the bot mark.
 */
export function CommentAvatar({
  name,
  url,
  bot,
  size = 24,
}: {
  name: string | null
  url?: string
  bot?: boolean
  size?: number
}) {
  const { id: hostId, invoke } = useHost()
  const picture = useQuery({
    queryKey: ['forge-avatar', hostId, url],
    queryFn: () => invoke('forge.avatar', url!),
    enabled: !!url,
    staleTime: Infinity,
    retry: false,
  })
  // A picture that will not draw falls back to the initials, as one the service never gave does.
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex flex-none items-center justify-center overflow-hidden rounded-full bg-fill font-medium text-muted-foreground [box-shadow:inset_0_0_0_1px_var(--line)]',
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {picture.data && broken !== picture.data ? (
        <img
          src={picture.data}
          alt=""
          width={size}
          height={size}
          draggable={false}
          className="size-full object-cover"
          onError={() => setBroken(picture.data ?? null)}
        />
      ) : bot ? (
        <Bot size={Math.round(size * 0.55)} />
      ) : (
        avatarInitials(name)
      )}
    </span>
  )
}
