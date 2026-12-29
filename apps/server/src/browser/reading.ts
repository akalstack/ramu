import type { BrowserPageSnapshot } from '@ramu/shared/browserBridge'
import { outlineChanges, renderOutline, type OutlineNode, type OutlineRequest } from '@ramu/shared/screenOutline'
import { budgetSnapshot } from './snapshotBudget'

type Text = { type: 'text'; text: string }

/** What a run last read of a tab, which its next action is compared with and `section`, `from` and `find` go back to. */
interface Read {
  snapshot: number
  url: string
  nodes: OutlineNode[]
}
const MAX_READS = 48
/** A page has a moment to answer a click before it is looked at again. */
const LOOKS = [150, 450]
/** A new page this short is shown at once, since the agent would read it next anyway; also the start of a longer one. */
const SHORT_PAGE = 2_000
/** A page just opened is shown whole up to this size: about 1,000 tokens, what a picture of it costs. */
const ARRIVAL_BUDGET = 4_000

const isPage = (value: unknown): value is BrowserPageSnapshot & { nodes: OutlineNode[] } =>
  !!value && typeof value === 'object' && Array.isArray((value as BrowserPageSnapshot).nodes)

const json = (value: unknown): Text => ({ type: 'text', text: JSON.stringify(value) })

/** Kept by run and tab outside the tool server, which providers reach anew for every request. */
export class PageReads {
  private readonly reads = new Map<string, Read>()

  /** The snapshot whose refs a further look keeps, when this run read the tab as an outline. */
  last(run: string, tabId: string): number | undefined {
    return this.reads.get(`${run}:${tabId}`)?.snapshot
  }

  /** The run went elsewhere in the tab, so what it read before is of another page. */
  forget(run: string, tabId: string) {
    this.reads.delete(`${run}:${tabId}`)
  }

  private keep(run: string, tabId: string, page: BrowserPageSnapshot & { nodes: OutlineNode[] }) {
    const key = `${run}:${tabId}`
    this.reads.delete(key)
    this.reads.set(key, { snapshot: page.snapshot, url: page.url, nodes: page.nodes })
    if (this.reads.size > MAX_READS) this.reads.delete(this.reads.keys().next().value!)
  }

  /** A page as the agent reads it. A browser from before outlines answers with the text and controls it knows. */
  show(run: string, tabId: string, value: unknown, request: OutlineRequest = {}): Text[] {
    if (!isPage(value)) return [json(budgetSnapshot(value))]
    this.keep(run, tabId, value)
    const { outline, omitted = [] } = renderOutline(value.nodes, request)
    if (value.truncated) omitted.push('the end of a very large page')
    const { matched } = value as { matched?: boolean }
    return [
      json({
        ...(matched === undefined ? {} : { matched }),
        url: value.url,
        title: value.title,
        tabId,
        snapshot: value.snapshot,
        ...(value.scroll ? { scroll: value.scroll } : {}),
        ...(omitted.length ? { omitted } : {}),
      }),
      { type: 'text', text: outline || 'Nothing to read on this page yet.' },
    ]
  }

  /**
   * The page an agent just opened: all of a short one, or the start of a longer one with how to read on, so it neither
   * asks again nor takes a picture to see where it is. Reading only: when it fails, the page is still open.
   */
  async arrive(run: string, tabId: string, look: () => Promise<unknown>): Promise<Text | null> {
    try {
      let page = await look()
      // A page drawn by its own scripts is often still empty when it has loaded.
      if (isPage(page) && !page.nodes.length) {
        await new Promise((resolve) => setTimeout(resolve, LOOKS[1]))
        page = await look()
      }
      if (!isPage(page)) return null
      if (!page.nodes.length)
        return { type: 'text', text: 'Nothing to read on this page yet. Read it with browser_snapshot in a moment.' }
      this.keep(run, tabId, page)
      const whole = renderOutline(page.nodes, { budget: ARRIVAL_BUDGET })
      const { outline, omitted = [] } = whole.omitted ? renderOutline(page.nodes, { budget: SHORT_PAGE }) : whole
      if (page.truncated) omitted.push('the end of a very large page')
      const head = omitted.length
        ? `The start of the page, snapshot ${page.snapshot}. Read on with browser_snapshot; not shown: ${omitted.join('; ')}.`
        : `The page, snapshot ${page.snapshot}:`
      return { type: 'text', text: `${head}\n${outline}` }
    } catch {
      return null
    }
  }

  /**
   * What an action changed, so the agent need not read the whole page again. `look` reads the page keeping its refs.
   * Reading only: when it fails, the action's own outcome still stands.
   */
  async after(run: string, tabId: string, look: (keep: number) => Promise<unknown>): Promise<Text | null> {
    const before = this.reads.get(`${run}:${tabId}`)
    if (!before) return null
    try {
      for (const wait of LOOKS) {
        await new Promise((resolve) => setTimeout(resolve, wait))
        const page = await look(before.snapshot)
        if (!isPage(page)) return null
        this.keep(run, tabId, page)
        if (page.snapshot !== before.snapshot) {
          const { outline, omitted } = renderOutline(page.nodes, { budget: SHORT_PAGE })
          const head = `The page is now ${page.url} (${JSON.stringify(page.title)}), snapshot ${page.snapshot}.`
          return {
            type: 'text',
            text:
              omitted || page.truncated || !outline ? `${head} Read it with browser_snapshot.` : `${head}\n${outline}`,
          }
        }
        const changes = outlineChanges(before.nodes, page.nodes)
        if (!changes) return { type: 'text', text: 'Much of the page changed. Read it with browser_snapshot.' }
        if (changes.length)
          return {
            type: 'text',
            text: `Changed on the page (refs still belong to snapshot ${page.snapshot}):\n${changes.join('\n')}`,
          }
      }
      return { type: 'text', text: 'Nothing on the page changed yet.' }
    } catch {
      return { type: 'text', text: 'Read the page to see what came of it.' }
    }
  }
}
