import { useMemo } from 'react'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { cn } from 'cn'
import { remarkChatReferences } from '@ramu/shared/chat/chatReferences'
import { ChatMarkdownImage } from './ChatImage'
import { chatMarkdownComponents } from './ChatMarkdown'
import { agentUrlTransform } from './agentUrlTransform'
import { ChatLink } from './ChatReferences'
import { MarkdownText } from './MarkdownText'

/**
 * What an agent wrote on a question card, read as its replies are: the same Markdown, links and pictures. Pictures are
 * held small (`.question-markdown` in chat.css) so the choices stay in reach.
 */
export function QuestionMarkdown({
  children,
  taskId,
  id,
  className,
}: {
  children: string
  taskId?: string
  id?: string
  className?: string
}) {
  // Stable component identities: fresh ones would remount each picture, closing its open viewer.
  const components = useMemo<Components>(
    () => ({
      ...chatMarkdownComponents,
      a: ({ href, children }) => (
        <ChatLink href={href} taskId={taskId}>
          {children}
        </ChatLink>
      ),
      img: ({ src, alt }) => (
        <ChatMarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} taskId={taskId} />
      ),
    }),
    [taskId],
  )
  return (
    <div id={id} className={cn('question-markdown min-w-0', className)}>
      <MarkdownText
        density="compact"
        remarkPlugins={[remarkGfm, remarkChatReferences]}
        urlTransform={agentUrlTransform}
        components={components}
      >
        {children}
      </MarkdownText>
    </div>
  )
}
