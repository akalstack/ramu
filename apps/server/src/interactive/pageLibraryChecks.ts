import type { ArtifactInfo } from '@ramu/shared/artifacts'
import type { PageStore } from './pages'

/**
 * Pages built from files keep the library versions they were built with. After this host ships other versions, each
 * page's kept checks run against them once, so a page that would break says so before a new version is built.
 */
export class PageLibraryChecks {
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly pages: PageStore,
    private readonly libraries: {
      pinned(): Record<string, string>
      check(page: ArtifactInfo): Promise<LibraryCheck>
      seen: { read(): Record<string, string>; write(seen: Record<string, string>): void }
    },
  ) {}

  /**
   * Once after the libraries this host ships change, runs each project page's kept checks against them. A page that
   * would break says so with Fix this, before anyone publishes a version built with them.
   */
  async checkLibraries() {
    const pinned = JSON.stringify(this.libraries.pinned())
    const seen = this.libraries.seen.read()
    let changed = false
    for (const page of this.pages.list()) {
      const document = this.pages.document(page.id)
      const built = JSON.stringify(document.reference.libraries ?? null)
      const key = `${page.id}:${page.version}`
      // Only a Page is built with the shipped libraries; a doc keeps its Markdown, not an HTML entry.
      const isPage = page.kind === 'page'
      // Clears what an earlier check wrongly said about one.
      if (!isPage && page.lastError?.device === 'host library check') this.pages.clearError(page.id)
      if (!isPage || !document.reference.libraries || built === pinned || seen[key] === pinned) continue
      seen[key] = pinned
      changed = true
      const result = await this.libraries
        .check(page)
        .catch((error: Error) => ({ passed: false, detail: error.message }))
      if (!result.passed)
        this.pages.reportError(page.id, {
          message: `With the libraries this host now ships, v${page.version} would break: ${result.detail}`,
          version: page.version,
          device: 'host library check',
        })
    }
    if (changed) this.libraries.seen.write(seen)
  }

  start() {
    // After startup settles, so a library update is checked once without slowing the host's start.
    this.timer ??= setTimeout(() => void this.checkLibraries().catch(() => {}), 60_000)
    this.timer.unref?.()
  }
}

/** What a page's kept checks said when run against the libraries this host now ships. */
export interface LibraryCheck {
  passed: boolean
  detail: string
}

/**
 * Rebuilds a project page from its sources with the libraries this host now ships and runs the checks kept with its
 * current version. A page whose bytes were built with other versions keeps working as published; this tells the person
 * before a new version would break it.
 */
export async function recheckLibraries(
  pages: PageStore,
  artifactId: string,
  checks: { action: 'click' | 'fill' | 'select' | 'check'; label: string; value?: string; expect: string }[],
  build: (files: NonNullable<ReturnType<PageStore['document']>['files']>, entry: string) => Promise<string>,
  preview: (
    html: string,
    checks: { action: 'click' | 'fill' | 'select' | 'check'; label: string; value?: string; expect: string }[],
    network: ReturnType<PageStore['document']>['reference']['network'],
  ) => Promise<{ errors: string[]; checks: { label: string; passed: boolean; detail: string }[] }>,
): Promise<LibraryCheck> {
  const document = pages.document(artifactId)
  if (!document.files?.length) return { passed: true, detail: 'No bundled libraries' }
  const html = await build(document.files, document.files[0]!.path)
  const result = await preview(html, checks, document.reference.network)
  const failed = result.checks.find((check) => !check.passed)
  if (result.errors.length) return { passed: false, detail: result.errors[0]!.slice(0, 300) }
  if (failed) return { passed: false, detail: `Check failed: ${failed.label}` }
  return { passed: true, detail: `${result.checks.length} checks passed` }
}
