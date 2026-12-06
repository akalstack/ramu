/**
 * What every host's plugins offer (themes, languages), each once by `key`: the first host to offer one supplies it, so
 * the same plugin on two hosts is listed once.
 */
export function firstOffers<T>(perHost: readonly (readonly T[])[], key: (item: T) => string): T[] {
  const seen = new Set<string>()
  return perHost.flat().filter((item) => {
    const id = key(item)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}
