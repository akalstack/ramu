import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { taskPullRequestState } from '@ramu/shared/pullRequestState'
import { PullRequestIcon } from '../src/git/PullRequestIcon'

it('draws the attention dot inside its own box, so no row can cut it', () => {
  const state = taskPullRequestState({ state: 'open', draft: false, stage: 'checks-failing' })
  for (const size of [13, 14, 15]) {
    const html = renderToStaticMarkup(
      createElement(PullRequestIcon, { pr: { state: 'open', draft: false }, state, size }),
    )
    const dot = /rounded-full[^>]*style="([^"]*)"/.exec(html)![1]!
    const px = (name: string) => Number(new RegExp(`(?:^|;)${name}:(-?[\\d.]+)`).exec(dot)![1])
    expect(px('right')).toBeGreaterThanOrEqual(0)
    expect(px('bottom')).toBeGreaterThanOrEqual(0)
  }
})
