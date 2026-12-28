import { ACTION_DONE } from '@ramu/shared/chat/questions'
import type { QuestionState } from '@ramu/shared/chat/questions'
import type { AgentEvent } from '@ramu/shared/types/agent'
import type { DesktopBrowserBroker } from './desktopBroker'

/**
 * Follows the questions that ask the person to act in a browser tab (`request_action`), so the tab is theirs from the
 * question to their answer: wherever that comes from, and however the question ends.
 */
export class AskedPages {
  /** The open questions of this kind, by request. */
  private readonly open = new Set<string>()

  constructor(
    private readonly broker: Pick<DesktopBrowserBroker, 'ask' | 'answered'>,
    private readonly status: (sessionId: string, requestId: string) => QuestionState,
    private readonly threadOf: (sessionId: string) => string,
  ) {}

  observe(sessionId: string, event: AgentEvent): void {
    // A helper's question is shown in its parent's transcript too; the helper's own record is the one that counts.
    if (event.kind === 'question' && !event.requestSource) {
      const place = event.questions.find((question) => question.open?.kind === 'browser')?.open
      if (place?.kind !== 'browser') return
      this.open.add(event.requestId)
      this.broker.ask({
        id: event.requestId,
        threadId: this.threadOf(sessionId),
        runId: sessionId,
        ...(place.tabId ? { tabId: place.tabId } : {}),
      })
    } else if (event.kind === 'question-state' || event.kind === 'request-resolved') {
      if (!this.open.has(event.requestId)) return
      const { outcome, answers } = this.status(sessionId, event.requestId)
      if (!outcome) return
      this.open.delete(event.requestId)
      this.broker.answered(event.requestId, Object.values(answers).includes(ACTION_DONE))
    }
  }
}
