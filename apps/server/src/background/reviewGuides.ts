import { parseReviewGuide, reviewGuidePrompt, type ReviewGuide } from '@ramu/shared/reviewGuide'
import type { PullRequestFile } from '@ramu/shared/types'

const KEY = 'pull-request-review-guides'
/** Guides kept on the host; the oldest are forgotten first. */
const KEPT = 100

interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

/** What writing a guide needs from the pull request and a model; supplied by the caller so this stays testable. */
export interface GuideSource {
  read(): Promise<{ title: string; body: string; head: string | null; files: PullRequestFile[] } | null>
  ask(prompt: string): Promise<{ message: string; model: string }>
}

/**
 * Review guides, one per pull request, kept on the host for the head commit each was written at. A guide is written
 * only when the person asks, and asked again for the same head it is the kept one; two asks at once share one write.
 */
export class ReviewGuides {
  private readonly writing = new Map<string, Promise<ReviewGuide>>()

  constructor(private readonly store: Store) {}

  private all(): Record<string, ReviewGuide> {
    return this.store.getAppState<Record<string, ReviewGuide>>(KEY, {})
  }

  get(url: string): ReviewGuide | null {
    return this.all()[url] ?? null
  }

  write(url: string, source: GuideSource): Promise<ReviewGuide> {
    const running = this.writing.get(url)
    if (running) return running
    const work = this.compose(url, source).finally(() => this.writing.delete(url))
    this.writing.set(url, work)
    return work
  }

  private async compose(url: string, source: GuideSource): Promise<ReviewGuide> {
    const pr = await source.read()
    if (!pr) throw new Error('Ramu cannot read this pull request’s files on this service yet.')
    if (!pr.head) throw new Error('The service did not say which commit this pull request is at. Try again.')
    const kept = this.get(url)
    if (kept?.head === pr.head) return kept
    if (!pr.files.length) throw new Error('This pull request changes no files to guide you through.')
    const answer = await source.ask(reviewGuidePrompt(pr, pr.files))
    const guide: ReviewGuide = {
      head: pr.head,
      ...parseReviewGuide(answer.message, pr.files),
      model: answer.model,
      at: Date.now(),
    }
    const next = Object.entries({ ...this.all(), [url]: guide })
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, KEPT)
    this.store.setAppState(KEY, Object.fromEntries(next))
    return guide
  }
}
