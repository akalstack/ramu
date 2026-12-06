import type { ComponentProps } from 'react'
import { cn } from 'cn'

/**
 * The panel tucked behind the composer's top edge. New chat and open chats share it so they cannot drift apart.
 * As wide as the composer and tucked under it by its corner radius, so the two share their edges.
 */
export function ComposerTray({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('composer-tray', className)} {...props} />
}
