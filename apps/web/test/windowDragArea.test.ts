// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { PageHeader } from '../src/components/page-header'
import { SectionMount } from '../src/navigation/SectionLayout'

afterEach(cleanup)

const page = (active: boolean) =>
  createElement(SectionMount, { section: 'pulls', active, children: createElement(PageHeader, { title: 'Pulls' }) })

describe('window drag areas', () => {
  it('go away with a page that stays mounted behind another, and come back with it', () => {
    const { container, rerender } = render(page(true))
    const areas = () => container.querySelectorAll('[data-window-drag]').length
    expect(areas()).toBe(1)
    rerender(page(false))
    expect(container.querySelector('h1')?.textContent).toBe('Pulls')
    expect(areas()).toBe(0)
    rerender(page(true))
    expect(areas()).toBe(1)
  })

  // App.tsx draws the title bar and the thread's header, which are only mounted while on screen.
  it('are drawn by one component everywhere else', () => {
    const src = join(import.meta.dirname, '../src')
    const drawing = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (path) => /\.(tsx?|css)$/.test(path) && /app-region:\s*drag/.test(readFileSync(join(src, path), 'utf8')),
    )
    expect(drawing.sort()).toEqual(['App.tsx', join('components', 'window-drag-area.tsx')])
  })
})
