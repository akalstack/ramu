import { declaredCapabilities, type ArtifactAccount, type ArtifactGrants, type ArtifactInfo } from './artifacts'

/**
 * What Artifact settings ticks, by capability and by the choices inside one: `ai:web`, `ai:mcp:<server>`,
 * `ai:mcpReads:<server>`, `ramu:<source>`, `mail:<account>` and `calendar:<account>`.
 */
export type GrantChoices = Record<string, boolean>

/** The ticks that show what the person has allowed so far. */
export function savedGrantChoices(page: Pick<ArtifactInfo, 'capabilities' | 'grants'>): GrantChoices {
  const { grants } = page
  const ai = grants.ai || undefined
  const ticked = [
    ...(ai?.mcp ?? []).map((server) => `ai:mcp:${server}`),
    ...(ai?.mcpReads ?? []).map((server) => `ai:mcpReads:${server}`),
    ...(grants.ramu || []).map((source) => `ramu:${source}`),
    ...(['mail', 'calendar'] as const).flatMap((kind) => (grants[kind] || []).map((id) => `${kind}:${id}`)),
  ]
  return {
    ...Object.fromEntries(declaredCapabilities(page.capabilities).map((name) => [name, !!grants[name]])),
    'ai:web': !!ai?.web,
    ...Object.fromEntries(ticked.map((key) => [key, true])),
  }
}

/**
 * The grants a set of ticks makes; AI keeps its model and daily limit. An account nobody ticked either way is allowed
 * when `fresh`, as in the first ask.
 */
export function grantsFromChoices(
  chosen: GrantChoices,
  model: 'fast' | 'smart',
  daily: number,
  page: Pick<ArtifactInfo, 'capabilities'>,
  accounts: ArtifactAccount[],
  fresh: boolean,
): ArtifactGrants {
  const grants: ArtifactGrants = {}
  for (const name of declaredCapabilities(page.capabilities)) {
    const on = chosen[name] ?? false
    if (name === 'ai') {
      const servers = page.capabilities.ai?.mcp ?? []
      const allowed = servers.filter((server) => chosen[`ai:mcp:${server}`])
      grants.ai = on
        ? {
            model,
            daily,
            ...(page.capabilities.ai?.web ? { web: !!chosen['ai:web'] } : {}),
            ...(servers.length
              ? { mcp: allowed, mcpReads: allowed.filter((server) => chosen[`ai:mcpReads:${server}`]) }
              : {}),
          }
        : false
    } else if (name === 'ramu')
      grants.ramu = on ? (page.capabilities.ramu?.sources ?? []).filter((source) => chosen[`ramu:${source}`]) : false
    else if (name === 'mail' || name === 'calendar') {
      const allowed = on
        ? accounts.filter((account) => account[name] && (chosen[`${name}:${account.id}`] ?? fresh)).map(({ id }) => id)
        : []
      grants[name] = allowed.length ? allowed : false
    } else grants[name] = on
  }
  return grants
}
