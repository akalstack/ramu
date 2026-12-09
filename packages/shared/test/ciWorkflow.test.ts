import { describe, expect, it } from 'vitest'
import { CI_CHECK, ciPath, ciSetupPrompt } from '../src/ciWorkflow'

describe('ciSetupPrompt', () => {
  it('names the workflow path and required check constant for each forge', () => {
    expect(CI_CHECK).toBe('CI')
    expect(ciPath('github')).toBe('.github/workflows/ci.yml')
    expect(ciPath('gitlab')).toBe('.gitlab-ci.yml')
  })

  it('requires looking up the latest stable versions, preserves GitHub guarantees, and notes branch protection', () => {
    const prompt = ciSetupPrompt({
      repoName: 'shop',
      forge: 'github',
      path: '.github/workflows/ci.yml',
      defaultBranch: 'main',
      exists: false,
      requireCi: true,
    })
    expect(prompt).toContain('Set up GitHub Actions (.github/workflows/ci.yml) for shop.')
    expect(prompt).toContain('Look up and use the latest stable versions rather than guessing from memory')
    expect(prompt).toContain('.node-version')
    expect(prompt).toContain('packageManager')
    expect(prompt).toContain('go.mod')
    expect(prompt).toContain('rust-toolchain')
    expect(prompt).toContain('Never use betas, release candidates or nightlies.')
    expect(prompt).toContain('Runs on pull requests and pushes to `main`.')
    expect(prompt).toContain('Uses dependency caching.')
    expect(prompt).toContain('Pins every action to its latest stable major version')
    expect(prompt).toContain('`permissions: { contents: read }`')
    expect(prompt).toContain('Names the job `CI`')
    expect(prompt).toContain('Reads secrets only from repository secrets')
    expect(prompt).toContain('pull_request_open')
    expect(prompt).toContain('Require CI to pass before merging')
    // No hardcoded action pins or built-in stack draft references remain in the brief.
    expect(prompt).not.toMatch(/actions\/[\w-]+@v\d+/)
    expect(prompt).not.toContain('draft')
  })

  it('handles existing workflows, GitLab CI, and multi-repository projects', () => {
    const prompt = ciSetupPrompt({
      repoName: 'api',
      forge: 'gitlab',
      path: '.gitlab-ci.yml',
      defaultBranch: 'develop',
      exists: true,
      requireCi: false,
      multiRepo: true,
    })
    expect(prompt).toContain('Review and update GitLab CI (.gitlab-ci.yml) for api.')
    expect(prompt).toContain('only change this repository in the project')
    expect(prompt).toContain('develop already has .gitlab-ci.yml')
    expect(prompt).toContain('latest stable official container image')
    expect(prompt).toContain('Never use betas, release candidates or nightlies.')
    expect(prompt).toContain('Runs on merge requests and pushes to `develop`.')
    expect(prompt).toContain('Reads secrets only from CI/CD variables')
    expect(prompt).not.toContain('Require CI to pass before merging')
  })
})
