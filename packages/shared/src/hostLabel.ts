/**
 * A host's name as a list row shows it. A host nobody renamed carries its machine's network name
 * (`build-box.eu-west-1.compute.internal`, `studio.local`), which pushes the row's other facts off the line, so a row
 * keeps the first label. A name someone typed, or a numeric address, is shown as it is.
 */
export function shortHostName(name: string): string {
  const value = name.trim()
  // A network name ends in a word (`.local`, `.internal`, `.net`); `v1.2` or `10.0.0.5` is a name or an address.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(value)) return value
  return value.slice(0, value.indexOf('.'))
}

/**
 * A host as a list that mixes hosts names it. The desktop lists the computer it runs on as "This host", which does not
 * say which one that is, so its own name is used where it is known.
 */
export const rowHostName = (host: { name: string; ownName?: string }): string =>
  shortHostName(host.ownName?.trim() || host.name)

/**
 * A name a computer was left with because nobody chose one: a cloud machine's `ip-172-31-5-9`, a bare address, or
 * `localhost`. Such a host is worth a name of its own.
 */
export function looksAutoNamed(name: string): boolean {
  const value = name.trim().toLowerCase()
  return (
    !value ||
    /^ip-\d{1,3}(-\d{1,3}){3}(\.[a-z0-9.-]+)?$/.test(value) ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(value) ||
    (value.includes(':') && /^\[?[0-9a-f:.]+\]?$/.test(value)) ||
    /^localhost(\.localdomain)?$/.test(value)
  )
}

/** One line, no control characters, at most 60 characters: how a saved host's name is kept on a device. */
const cleanName = (name: string | null | undefined) =>
  (name ?? '')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)

/**
 * A device's saved host: its name, and whether the person renamed it on that device. Unknown when pairing could not
 * tell (the host's own name was not known yet) or for a 1.x save that did not record it.
 */
interface FollowedHostName {
  name: string
  named?: boolean
}

/**
 * The name a device shows for a host it saved: the name the host is listed under in the Ramu account, else the name the
 * host reports itself, unless the person renamed it on this device. A save that does not say counts as renamed only
 * when its name is none the host was known by (`copies`: what pairing could have copied, such as the address's
 * hostname) and does not look generated. With neither name known, the save is left as it is.
 */
export function followHostName(
  saved: FollowedHostName,
  seen: { own?: string | null; listed?: string | null; copies?: (string | null | undefined)[] },
): FollowedHostName {
  const truth = cleanName(seen.listed) || cleanName(seen.own)
  if (!truth) return saved
  const same = (other: string | null | undefined) =>
    !!other && cleanName(other).toLowerCase() === cleanName(saved.name).toLowerCase()
  const named =
    saved.named ??
    !(looksAutoNamed(saved.name) || [seen.own, seen.listed, ...(seen.copies ?? [])].some((other) => same(other)))
  return { name: named ? saved.name : truth, named }
}
