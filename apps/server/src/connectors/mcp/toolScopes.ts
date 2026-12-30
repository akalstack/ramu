import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { extractWWWAuthenticateParams } from '@modelcontextprotocol/sdk/client/auth.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { McpConnectorConnectionError } from './errors'

/** What a sign-in may be asked for at most, so a long tool list cannot make an address no browser opens. */
const MOST_SCOPE_TEXT = 2000

/** The scopes in a server's own text, or nothing when it is too long; only characters a scope may have (RFC 6749). */
export function scopesIn(text: unknown): string[] {
  if (typeof text !== 'string' || text.length > MOST_SCOPE_TEXT) return []
  return text.split(' ').filter((entry) => /^[\x21\x23-\x5B\x5D-\x7E]+$/.test(entry))
}

const schemesSchema = z.array(z.object({ type: z.string(), scopes: z.array(z.string()).optional() }))

/** The SDK's own tool schema drops `securitySchemes`, which some servers give only there and others only in `_meta`. */
const toolsPageSchema = z.object({
  tools: z.array(
    z.object({
      name: z.string(),
      securitySchemes: z.unknown().optional(),
      _meta: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
  nextCursor: z.string().optional(),
})

/**
 * The access the tools that are on say they need, for a sign-in to a server that also answers without one. Such a
 * server names no scopes by refusing a request, and its metadata lists every one it has. Undefined when no tool says.
 */
export async function scopesOfTools(
  client: Pick<Client, 'request'>,
  isOn: (tool: string) => boolean,
  signal: AbortSignal,
): Promise<string | undefined> {
  const wanted = new Set<string>()
  const all = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < 20; page++) {
    const { tools, nextCursor } = await client.request(
      { method: 'tools/list', params: cursor ? { cursor } : {} },
      toolsPageSchema,
      { signal, timeout: 15_000 },
    )
    for (const tool of tools) {
      const schemes = schemesSchema.safeParse(tool.securitySchemes ?? tool._meta?.securitySchemes)
      if (!schemes.success) continue
      for (const { type, scopes } of schemes.data)
        if (type === 'oauth2')
          for (const scope of (scopes ?? []).flatMap(scopesIn)) {
            all.add(scope)
            if (isOn(tool.name)) wanted.add(scope)
          }
    }
    if (!nextCursor || nextCursor === cursor) break
    cursor = nextCursor
  }
  const scope = [...(wanted.size ? wanted : all)].join(' ')
  return scope && scope.length <= MOST_SCOPE_TEXT ? scope : undefined
}

/** One tool needs a sign-in, or more than the one there is; the server's other tools work as they did. */
export const toolNeedsAccess = (scope?: string) =>
  new McpConnectorConnectionError('insufficient-permission', undefined, undefined, { moreAccess: true }, scope)

/** A refusal a server puts in an ordinary answer, because its connection is open to anyone and only this tool is not. */
export function accessAsked(result: CallToolResult): McpConnectorConnectionError | null {
  const said = result._meta?.['mcp/www_authenticate']
  const challenge = Array.isArray(said) ? said[0] : said
  if (!result.isError || typeof challenge !== 'string') return null
  try {
    const headers = { 'www-authenticate': challenge }
    const { scope } = extractWWWAuthenticateParams(new Response(null, { status: 401, headers }))
    return toolNeedsAccess(scopesIn(scope).join(' ') || undefined)
  } catch {
    // Not something a header can hold; that it asks for a sign-in is still clear.
    return toolNeedsAccess()
  }
}
