export type ReleaseChannel = 'alpha' | 'beta' | 'rc' | 'stable'

/** The release line a version number belongs to, from the version itself; null when it names none of them. */
export function releaseChannel(version: string): ReleaseChannel | null {
  const match = /^v?\d+\.\d+\.\d+(?:-([A-Za-z]+)[0-9A-Za-z.-]*)?(?:\+[0-9A-Za-z.-]+)?$/.exec(version)
  if (!match) return null
  const label = match[1]?.toLowerCase()
  if (!label) return 'stable'
  return label === 'alpha' || label === 'beta' || label === 'rc' ? label : null
}
