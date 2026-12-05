import { InstalledPackages } from './PluginSettings'

/**
 * Settings → Connectors on the phone: the services built into Ramu (Jira, Linear, Google, Microsoft) the host is signed
 * in to, and the MCP servers other hosts sent it to review. Signing in stays on the host.
 */
export function ConnectorSettings({ hostId }: { hostId: string }) {
  return <InstalledPackages hostId={hostId} builtIn />
}
