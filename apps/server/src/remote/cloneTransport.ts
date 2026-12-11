/** How Git reaches a server: SSH keys, or HTTPS with the host's signed-in credentials. */
export type CloneTransport = 'ssh' | 'https'

export function transportOf(url: string): CloneTransport {
  return /^https?:\/\//.test(url) ? 'https' : 'ssh'
}

/** The server a clone address points at, lowercased and without user or port, so SSH and HTTPS share one entry. */
export function cloneServer(url: string): string | null {
  const scp = /^[^@/\s]+@([^:/\s]+):/.exec(url)
  if (scp) return scp[1]!.toLowerCase()
  try {
    return new URL(url).hostname.toLowerCase() || null
  } catch {
    return null
  }
}

/**
 * The same repository over the other transport: `git@host:owner/repo.git` and `ssh://git@host[:port]/owner/repo.git`
 * become `https://host/owner/repo.git`, and the reverse. A custom SSH port says nothing about the HTTPS one, so it is
 * dropped; an HTTPS port is not carried to SSH either. Null when the address has no path to carry over.
 */
export function alternateCloneUrl(url: string): string | null {
  const scp = /^([^@/\s]+)@([^:/\s]+):\/?(.+)$/.exec(url)
  if (scp) return `https://${scp[2]}/${scp[3]}`
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const path = parsed.pathname.replace(/^\/+/, '')
  if (!path || !parsed.hostname) return null
  if (parsed.protocol === 'ssh:') return `https://${parsed.hostname}/${path}`
  if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return `git@${parsed.hostname}:${path}`
  return null
}

/**
 * Whether a failed clone was refused by the transport itself (no key, an unknown or changed host key, credentials
 * missing or rejected), which the other transport may get past. A missing repository, a full disk or a network
 * failure would fail the same way over either, so they are not retried.
 */
export function transportRefusal(stderr: string): 'auth' | 'host-key' | null {
  if (
    /Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED|No (?:ED25519|RSA|ECDSA)? ?host key is known/i.test(
      stderr,
    )
  )
    return 'host-key'
  if (
    /Permission denied \((?:publickey|password|keyboard-interactive)|no more authentication methods|could not read (?:Username|Password)|terminal prompts disabled|Authentication failed|Invalid username or (?:password|token)|HTTP Basic: Access denied|returned error: 40[13]|\b40[13] (?:Unauthorized|Forbidden)/i.test(
      stderr,
    )
  )
    return 'auth'
  return null
}

/**
 * Git configuration for one HTTPS clone, passed in the environment so the token never shows in a process listing and
 * is never written to the new checkout's configuration.
 */
export function httpsAuthEnvironment(url: string, username: string, token: string): Record<string, string> {
  const base = new URL(url)
  const header = `Authorization: Basic ${Buffer.from(`${username}:${token}`).toString('base64')}`
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${base.protocol}//${base.host}/.extraHeader`,
    GIT_CONFIG_VALUE_0: header,
  }
}
