import { describe, expect, it } from 'vitest'
import { EMPTY_PROJECT_DRAFT, newProjectRequest, ramuMakesProject } from '../src/composer/newProjectDraft'

const draft = (change: Partial<typeof EMPTY_PROJECT_DRAFT>) => ({ ...EMPTY_PROJECT_DRAFT, ...change })

describe('new project prompt', () => {
  it('creates a named project for agent-led scaffolding', () => {
    expect(ramuMakesProject(draft({ name: 'shop' }))).toBe(true)
    expect(ramuMakesProject(EMPTY_PROJECT_DRAFT)).toBe(false)
  })

  it('asks the agent with the name, build prompt, and chosen folder', () => {
    expect(newProjectRequest(EMPTY_PROJECT_DRAFT, 'A booking page', null)).toBe('Start a new project: A booking page')
    expect(newProjectRequest(draft({ name: 'shop' }), 'A shop', null)).toBe(
      'Start a new project named shop, with the stack you recommend: A shop',
    )
    expect(newProjectRequest(draft({ name: 'desk' }), 'A notes app using Tauri', '/work')).toBe(
      'Start a new project named desk, with the stack you recommend: A notes app using Tauri\n\nPut it in /work.',
    )
  })
})
