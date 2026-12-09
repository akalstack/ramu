// Set up CI: target paths, branch-protection status and the agent brief that inspects the repository, looks up the
// latest stable action, runner and toolchain versions, writes the workflow, opens a pull request and gets CI green.

/** The forges whose CI workflow Ramu sets up. */
export type CiForge = 'github' | 'gitlab'

/** What Set up CI checks on a repository's default branch before starting the agent thread. */
export interface CiPreview {
  forge: CiForge
  path: string
  defaultBranch: string
  /** The default branch already has this file. */
  exists: boolean
  /** Requiring CI before merge is offered checked: Ramu created this repository, so no one relies on its old rules. */
  requireByDefault: boolean
}

/** What happened to branch protection after Set up CI, when the person asked for it. */
export type CiProtection =
  { state: 'required' | 'already' | 'protected' | 'unsupported' } | { state: 'failed'; message: string }

export interface CiSetupResult {
  url: string | null
  path: string
  protection: CiProtection | null
}

/** The check name the job reports, which branch protection requires. */
export const CI_CHECK = 'CI'

/** Where the CI file lives for a forge, relative to the repository root. */
export function ciPath(forge: CiForge): string {
  return forge === 'github' ? '.github/workflows/ci.yml' : '.gitlab-ci.yml'
}

export interface CiSetupPromptInput {
  repoName: string
  forge: CiForge
  path: string
  defaultBranch: string
  exists: boolean
  requireCi: boolean
  /** True when the project has more than one repository, so the brief names which one to touch. */
  multiRepo?: boolean
}

/**
 * The brief for an agent thread that sets up CI for a repository: always inspect the real stack and look up the latest
 * stable versions (never a hardcoded template, beta, release candidate or nightly), write the workflow with Ramu's
 * guarantees, open the pull request and fix CI until it passes.
 */
export function ciSetupPrompt(input: CiSetupPromptInput): string {
  const forgeName = input.forge === 'github' ? 'GitHub Actions' : 'GitLab CI'
  const prName = input.forge === 'github' ? 'pull request' : 'merge request'
  const versions =
    input.forge === 'github'
      ? '2. Look up and use the latest stable versions rather than guessing from memory: the latest stable major release of every action (such as `actions/checkout`, `actions/setup-node`, `actions/setup-python`, `actions/setup-go`, `actions/setup-java`, `actions/cache`, etc.) and of the runner, plus the language and package-manager versions the repository itself declares (`.node-version`, `.nvmrc`, `engines`, `packageManager`, `.python-version`, `go.mod`, `rust-toolchain`, `rust-toolchain.toml`, `.tool-versions`, etc.), or the current stable/LTS release when the repository declares none. Never use betas, release candidates or nightlies.'
      : '2. Look up and use the latest stable versions rather than guessing from memory: the latest stable official container image and runner setup, plus the language and package-manager versions the repository itself declares (`.node-version`, `.nvmrc`, `engines`, `packageManager`, `.python-version`, `go.mod`, `rust-toolchain`, `rust-toolchain.toml`, `.tool-versions`, etc.), or the current stable/LTS release when the repository declares none. Never use betas, release candidates or nightlies.'
  const guarantees =
    input.forge === 'github'
      ? [
          `- Runs on pull requests and pushes to \`${input.defaultBranch}\`.`,
          '- Uses dependency caching.',
          '- Pins every action to its latest stable major version (for example `@v4`), looked up rather than assumed.',
          '- Sets `permissions: { contents: read }` (least privilege).',
          `- Names the job \`${CI_CHECK}\` so branch protection’s required check matches.`,
          '- Reads secrets only from repository secrets (never hardcoded values).',
        ]
      : [
          `- Runs on merge requests and pushes to \`${input.defaultBranch}\`.`,
          '- Uses dependency caching.',
          '- Reads secrets only from CI/CD variables (never hardcoded values).',
        ]
  return [
    input.exists
      ? `Review and update ${forgeName} (${input.path}) for ${input.repoName}.`
      : `Set up ${forgeName} (${input.path}) for ${input.repoName}.`,
    '',
    '<ramu-context>',
    `Repository: ${input.repoName}${input.multiRepo ? ' (only change this repository in the project)' : ''}`,
    `Hosting service: ${forgeName}`,
    `Workflow file: ${input.path}`,
    `Default branch: ${input.defaultBranch}`,
    ...(input.exists
      ? [
          `Note: ${input.defaultBranch} already has ${input.path}. Read it first and update or fix it rather than discarding working steps.`,
        ]
      : []),
    '',
    'Steps:',
    '1. Inspect the repository: manifests, lockfiles, `ramu.json` (`stack.build` / `stack.test`), existing scripts, monorepo layout or subpackages, services the tests need (such as Postgres or Redis), and any existing CI files.',
    versions,
    `3. Write \`${input.path}\` directly for this project’s stack (using \`ci_setup\` or your file tools) and keep these guarantees:`,
    ...guarantees,
    `4. Commit on a new branch and open a ${prName} into \`${input.defaultBranch}\` using \`pull_request_open\`.`,
    ...(input.requireCi
      ? [
          `   Ramu will automatically apply “Require CI to pass before merging” on \`${input.defaultBranch}\` when the ${prName} opens. If \`pull_request_open\` reports a \`branchProtection\` problem (such as missing admin access or a plan limit), include it in your summary.`,
        ]
      : []),
    `5. After opening the ${prName}, end your turn so Ramu follows CI on it and wakes you if checks fail. Fix any workflow failures and push until CI passes, or report clearly what only the person can fix (for example a missing repository secret or GitHub token \`workflow\` scope).`,
    '</ramu-context>',
  ].join('\n')
}
