// When everything in the film happens, in seconds, and where it stands. film.html draws it and film.mjs turns it into files.

export const LENGTH = 28
/** The moment each shape's poster shows, and the part a README plays by itself. */
export const POSTERS = { wide: 22.9, tall: 22.9 }
export const LOOP = { from: 9.2, length: 10.6 }

export const TIMES = {
  lines: [0.45, 1.1, 1.75],
  gather: 2.45,
  typing: [3.15, 5.25],
  send: 5.75,
  threads: 6.3,
  /** A thread finishes, then another asks. */
  finished: 8.6,
  asking: 9.7,
  phone: 11,
  answer: 12.55,
  choice: 13.95,
  submit: 14.95,
  back: 15.2,
  second: 16.9,
  third: 17.9,
  devices: 19.8,
  leave: 23.7,
  name: 24.3,
}
export const LINES = ['Customers forget', 'Receipts cut off', 'Pricing needs a plan']

const NIGHT = '#16132a'
const INK = '#17132e'
/** The colours that flood in, each from a place on screen. */
export const COLORS = {
  night: NIGHT,
  ink: INK,
  lilac: '#ece6ff',
  violet: '#5b4ae0',
  accent: '#7d6cff',
  amber: '#ffd27a',
  mint: '#b9f2d0',
}

/** Each shape of the film: its size in points and where its parts stand. `list` is the device whose thread cards it shows. */
export const SHAPES = {
  wide: {
    width: 1280,
    height: 720,
    scale: 2,
    list: 'desktop',
    lines: { size: 112, step: 138 },
    say: { words: ['Say it once.'], x: 640, y: 170, size: 84, align: 'center' },
    composer: { x: 640, y: 420, from: 1.66, to: 1.45, slide: 14 },
    threads: { x: 196, y: 262, scale: 1.32, gap: 24, stem: 112 },
    each: { words: ['A thread for each job.'], x: 160, y: 176, size: 68, align: 'left' },
    asks: { words: ['One has a question.'], x: 160, y: 176, size: 68, align: 'left' },
    anywhere: { words: ['Answer from', 'anywhere.'], x: 84, y: 330, size: 88, align: 'left' },
    phone: { x: 930, y: 44, scale: 0.98, near: 1.1, turn: -9, notice: 1.3, aside: -46 },
    options: { x: 884, scale: 1.36, gap: 11 },
    back: { x: 640, y: 424, scale: 1.32 },
    carries: { words: ['The work carries on.'], x: 640, y: 170, size: 72, align: 'center' },
    merge: { words: ['Checks pass. You merge.'], x: 640, y: 170, size: 72, align: 'center' },
    pocket: { words: ['On your desk and in your pocket.'], x: 640, y: 72, size: 54, align: 'center' },
    devices: { desktop: { x: 88, y: 132, scale: 0.625 }, phone: { x: 936, y: 178, scale: 0.6 } },
    name: { x: 640, y: 292, size: 170 },
  },
  tall: {
    width: 540,
    height: 675,
    scale: 2,
    list: 'phone',
    lines: { size: 51, step: 68 },
    say: { words: ['Say it once.'], x: 270, y: 216, size: 62, align: 'center' },
    composer: { x: 270, y: 396, from: 1.2, to: 0.71, slide: 0 },
    threads: { x: 86, y: 232, scale: 1.17, gap: 18, stem: 42 },
    each: { words: ['A thread for each job.'], x: 74, y: 164, size: 41, align: 'left' },
    asks: { words: ['One has a question.'], x: 74, y: 164, size: 41, align: 'left' },
    anywhere: { words: ['Answer from', 'anywhere.'], x: 270, y: 92, size: 54, align: 'center' },
    phone: { x: 270, y: 178, scale: 0.86, near: 0.96, turn: 0, notice: 1.28, aside: 0 },
    options: { x: 270, scale: 1.36, gap: 9 },
    back: { x: 270, y: 385, scale: 1.3 },
    carries: { words: ['The work', 'carries on.'], x: 270, y: 128, size: 54, align: 'center' },
    merge: { words: ['Checks pass.', 'You merge.'], x: 270, y: 128, size: 54, align: 'center' },
    pocket: { words: ['On your desk', 'and in your pocket.'], x: 270, y: 92, size: 46, align: 'center' },
    devices: { desktop: { x: 24, y: 206, scale: 0.4 }, phone: { x: 300, y: 262, scale: 0.44 } },
    name: { x: 270, y: 282, size: 140 },
  },
}
