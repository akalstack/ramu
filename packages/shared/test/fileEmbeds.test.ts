import { expect, it } from 'vitest'
import { embeddedFilesAsLinks, splitEmbeddedFiles } from '../src/chat/fileEmbeds'

it('takes each file on the host out of a reply once, and leaves links, web pictures and code', () => {
  const kept = '[a](/tmp/a.pdf) ![web](https://ramu.dev/a.png) `![x](/tmp/x.pdf)`\n\n```md\n![y](/tmp/y.pdf)\n```'
  expect(
    splitEmbeddedFiles(
      `${kept}\n\n![Report](/tmp/my report (1).pdf)\n![Again](</tmp/my report (1).pdf>)\n![](/tmp/b.png)`,
    ),
  ).toEqual({
    text: kept,
    files: [
      { caption: 'Report', path: '/tmp/my report (1).pdf' },
      { caption: '', path: '/tmp/b.png' },
    ],
  })
})

it('shows an embedded file that is no picture as a link in the app', () => {
  expect(embeddedFilesAsLinks('![Report](/tmp/a.pdf) ![](/tmp/b.csv) ![Shot](/tmp/c.png)')).toBe(
    '[Report](</tmp/a.pdf>) [b.csv](</tmp/b.csv>) ![Shot](/tmp/c.png)',
  )
  expect(embeddedFilesAsLinks('![Plan](ramu://artifact/plan)')).toBe('[Plan](<ramu://artifact/plan>)')
})
