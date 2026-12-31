import { visibleReply } from './visibleReply'
import type { AgentEvent } from '../types/agent'
import { messageSender, senderLabel } from '@ramu/shared/chat/messageSender'
import type { ToolCallDisplay } from './toolCallDisplay'

/** A line of Markdown that starts a block of text must not read as one inside the block it sits in. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const english = (text: string, values: Record<string, string> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '')

/**
 * A thread's conversation as readable Markdown, for "Copy conversation as text": the person's messages and the agent's replies in
 * order, each under its speaker; a message from another thread, a routine or a chat app is under its sender's name. With `toolCalls` shown, each tool call is one line naming it, as the transcript's
 * own row does; their inputs and outputs are left out, so nothing is copied that the transcript does not already show
 * in its collapsed form. Anything else the transcript draws (cards, status notes) is left out.
 */
export function threadMarkdown(
  events: readonly AgentEvent[],
  options: { title: string; toolCalls: ToolCallDisplay; person?: string; agent?: string },
): string {
  const person = options.person ?? 'You'
  const agent = options.agent ?? 'Agent'
  const blocks: string[] = []
  // Replies come in pieces: those back to back, with no one else speaking between, are one reply.
  let reply: string[] = []
  const endReply = () => {
    const text = reply.join('\n\n').trim()
    if (text) blocks.push(`**${agent}**\n\n${text}`)
    reply = []
  }
  for (const event of events) {
    switch (event.kind) {
      case 'user': {
        endReply()
        const sender = messageSender(event.from)
        const files = (event.attachments ?? []).map((file) => oneLine(file.name)).filter(Boolean)
        const text = [event.text.trim(), ...files.map((name) => `(attached: ${name})`)].filter(Boolean).join('\n')
        if (text)
          blocks.push(`**${sender.kind === 'person' ? person : oneLine(senderLabel(sender, english))}**\n\n${text}`)
        break
      }
      case 'text':
        if (visibleReply(event.text).trim()) reply.push(visibleReply(event.text).trim())
        break
      case 'tool-use':
        if (options.toolCalls === 'shown') {
          const line = oneLine(event.summary || event.title || event.name)
          if (line) reply.push(`- Tool: ${line}`)
        }
        break
    }
  }
  endReply()
  const title = oneLine(options.title)
  return `${title ? `# ${title}\n\n` : ''}${blocks.join('\n\n')}\n`
}
