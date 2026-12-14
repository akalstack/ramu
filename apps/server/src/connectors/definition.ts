// What a built-in connector is made of, as Ramu ships it: the key or sign-in it asks for, the MCP servers it gives
// threads, the remote servers that sign in with the service's own account, and the skills it brings.

/** The one key or sign-in a connector asks for. */
export interface ConnectorKey {
  id: string
  label: string
  /** The variable a server's header names to receive the key, as `${NAME}`. */
  env: string
  kind: 'token' | 'sign-in'
  /** Where the token is made. */
  page?: string
  /** What to choose there, or how to make the sign-in client. */
  scope: string
  /** What a pasted token looks like, so a wrong paste is caught before the service is called. */
  pattern?: string
  /** Values asked beside the token, each with the variable a header names it by. */
  fields?: { id: string; label: string; env: string; kind?: 'text' | 'url' }[]
  /** For a plugin's token: an address read with it and the answer's field naming whose it is. */
  account?: { url: string; field: string }
  signIn?: {
    authorizeUrl: string
    tokenUrl: string
    scopes: string[]
    /** Where the person makes their own sign-in client. */
    clientPage: string
    /** The token endpoint wants the client's secret beside its id. */
    clientSecret?: boolean
    params?: Record<string, string>
    /** Who signed in: an address read with the new token, and the answer's field naming the account. */
    account: { url: string; field: string }
  }
}

export interface ConnectorDefinition {
  label: string
  description: string
  keywords: string[]
  key: ConnectorKey
  /** Its MCP servers by name: each one's address, and headers that may name the key's variables. */
  servers: Record<string, { url: string; headers?: Record<string, string> }>
  /** Remote servers that sign in with the service's own account rather than the key. */
  accounts?: { server: string; label: string }[]
  /** Skills that come with it, by name: each one's SKILL.md. */
  skills: Record<string, string>
  /** Every file of a skill that has more than its SKILL.md (base64 by path), by skill name. */
  skillFiles?: Record<string, { files: Record<string, string>; executable?: string[] }>
}
