import { cn } from 'cn'
import { MessageFooter } from '@/components/ui/message'

/**
 * The row under a message: time, copy and the like. It shows on hover, focus and while its menu is open; `latest` keeps
 * it visible. Shown or not it has its height, so showing it moves nothing, and it stands inside the space under its message
 * (`message-actions` in chat.css).
 */
export function MessageActions({
  latest,
  className,
  ...props
}: React.ComponentProps<typeof MessageFooter> & { latest?: boolean }) {
  return (
    <MessageFooter
      className={cn(
        'message-actions h-6 gap-1 px-0 opacity-0 focus-within:opacity-100 group-hover/message:opacity-100 has-[[aria-expanded=true]]:opacity-100',
        latest && 'opacity-100',
        className,
      )}
      {...props}
    />
  )
}
