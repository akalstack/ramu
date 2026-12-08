// How a repository's lander verifies a batch of threads before main moves: where the full suite runs, and when a
// clean update from main needs only the quick check.

/**
 * Where the lander runs a batch's full suite: `local` on this host, `ci` on the repository's own CI (the batch is
 * pushed to a temporary branch and its checks are waited for), `auto` on CI when the repository has it and this host is
 * loaded, else here.
 */
export const FULL_SUITE_PLACES = ['local', 'ci', 'auto'] as const
export type FullSuitePlace = (typeof FULL_SUITE_PLACES)[number]

/** English copy keys for each place, translated where they are shown. */
export const FULL_SUITE_LABEL: Record<FullSuitePlace, { title: string; help: string }> = {
  local: { title: 'On this host', help: 'The project’s checks run here before main moves.' },
  ci: { title: 'On CI', help: 'Ramu pushes the batch to a temporary branch and waits for its CI checks.' },
  auto: { title: 'Automatic', help: 'On CI while this host is busy, here otherwise.' },
}

/**
 * Where this batch's full suite runs. CI needs both a CI the repository has and a landing that pushes, since the batch
 * reaches CI only through the Git host; without them it runs here whatever was chosen.
 */
export function fullSuiteRunsOn(
  place: FullSuitePlace,
  facts: { ci: boolean; pushes: boolean; loaded: boolean },
): 'local' | 'ci' {
  if (!facts.ci || !facts.pushes) return 'local'
  if (place === 'ci') return 'ci'
  if (place === 'auto' && facts.loaded) return 'ci'
  return 'local'
}

/**
 * After a branch was updated from main: `quick` when the update merged without a conflict and none of the incoming
 * commits touched a file the branch changes, since nothing the branch was verified against moved; `full` otherwise.
 */
export function checksAfterUpdate(update: {
  conflicts: number
  incoming: readonly string[]
  own: readonly string[]
}): 'quick' | 'full' {
  if (update.conflicts > 0) return 'full'
  const own = new Set(update.own)
  return update.incoming.some((file) => own.has(file)) ? 'full' : 'quick'
}

/**
 * Finds the first of `count` merged branches whose prefix fails, knowing all `count` together fail and none pass
 * trivially: `passes(k)` runs the suite on the first `k` branches merged. Returns the failing branch's index and how
 * many before it passed together (0 when none was run), in about log2(count) runs.
 */
export async function bisectBatch(
  count: number,
  passes: (prefix: number) => Promise<boolean>,
): Promise<{ culprit: number; passing: number }> {
  let good = 0
  let bad = count
  while (bad - good > 1) {
    const middle = Math.floor((good + bad) / 2)
    if (await passes(middle)) good = middle
    else bad = middle
  }
  return { culprit: bad - 1, passing: good }
}

/**
 * The full-suite choice as a project's delivery settings show it, the same on every device: each place once, the one
 * that applies when nobody chose marked with where that comes from (the repository's `ramu.json`, else this host's
 * default), and the line under it for the place that applies now. Picking the marked place follows it again, so a
 * later change to `ramu.json` still counts.
 */
export function fullSuiteChoices(
  status: { fullSuite: { chosen: FullSuitePlace | null; repository: FullSuitePlace | null; place: FullSuitePlace } },
  t: (key: string, values?: Record<string, string | number>) => string,
  shown: FullSuitePlace = status.fullSuite.place,
): {
  choices: { place: FullSuitePlace; value: FullSuitePlace | null; label: string; tag?: string; selected: boolean }[]
  help: string
} {
  const { repository } = status.fullSuite
  const fallback = repository ?? 'local'
  return {
    choices: FULL_SUITE_PLACES.map((place) => ({
      place,
      value: place === fallback ? null : place,
      label: t(FULL_SUITE_LABEL[place].title),
      ...(place === fallback ? { tag: repository ? t('From ramu.json') : t('Default') } : {}),
      selected: place === shown,
    })),
    help: t(FULL_SUITE_LABEL[shown].help),
  }
}
