import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { z } from 'zod'
import { checkoutCi } from './setup'

/** `ci_setup` reads or writes the CI file in the thread's own checkout; the authenticated session picks the checkout. */
export function registerCiTools(server: McpServer, source: AgentSessionInfo, current: () => AgentSessionInfo) {
  server.registerTool(
    'ci_setup',
    {
      description:
        'Reads or writes this thread’s CI workflow file (.github/workflows/ci.yml on GitHub, .gitlab-ci.yml on GitLab). Call without content to check the hosting service, default branch, required check name (CI) and any existing workflow file. Pass content after inspecting the repository and looking up the latest stable action, runner and toolchain versions (honoring versions the repository pins, with no betas, release candidates or nightlies) to write the workflow before committing on a branch and opening a pull request.',
      inputSchema: {
        content: z
          .string()
          .trim()
          .min(1)
          .max(200_000)
          .optional()
          .describe(
            'The full CI workflow YAML written for this repository using the latest stable action, runner and toolchain versions. Omit to inspect the target path, hosting service, default branch and any existing workflow file first.',
          ),
      },
    },
    async ({ content }) => {
      const session = current()
      if (session.id !== source.id || session.cwd !== source.cwd)
        throw new Error('The thread’s checkout changed. Reconnect before trying again.')
      const { forge, path, defaultBranch, requiredCheck, written, existing } = await checkoutCi(session.cwd, content)
      const result = {
        path,
        forge,
        defaultBranch,
        requiredCheck,
        written,
        ...(existing !== null ? { existing } : {}),
        next: written
          ? 'Commit the workflow on a branch and open a pull request with pull_request_open, then follow CI until checks pass.'
          : existing !== null
            ? `Read existing ${path}, verify the repository’s stack and look up the latest stable versions, then pass updated content (or edit ${path}) before opening a pull request.`
            : `Inspect the repository’s stack, look up the latest stable action, runner and toolchain versions (no betas, release candidates or nightlies), then pass content to write ${path}.`,
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] }
    },
  )
}
