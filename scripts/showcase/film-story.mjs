// When everything in the film happens, in seconds, and where it stands. film.html draws it and film.mjs turns it into files.

export const LENGTH = 29.5
/** The moment each shape's poster shows, and the part a README plays by itself. */
export const POSTERS = { wide: 24, tall: 24 }
export const LOOP = { from: 9.4, length: 10.4 }

/** One beat of the music. The moments below that a listener hears sit on beats or simple parts of one. */
export const BEAT = 0.625
export const TIMES = {
  lines: [0.55, 1.2, 1.825],
  gather: 2.5,
  typing: [3.15, 5.15],
  send: 5.625,
  threads: 6.375,
  /** A thread finishes, then another asks. */
  finished: 8.75,
  asking: 10,
  phone: 11.25,
  answer: 12.5,
  choice: 13.75,
  submit: 14.75,
  back: 15,
  second: 16.875,
  third: 18.125,
  devices: 20,
  /** The view leaves the finished threads for both devices. */
  pull: 21.875,
  leave: 25,
  name: 25.625,
}
/** When the dot sets off for each line, how long it is in the air, and when each thread's card arrives. */
export const HOPS = [TIMES.lines[0] - 0.2, TIMES.lines[1] - 0.05, TIMES.lines[2] - 0.05]
export const HOP = 0.36
export const ARRIVALS = [0, 1, 2].map((index) => TIMES.threads + 0.5 + (index * BEAT) / 4)
/** The music the site's film plays, one of film-sound.mjs's. */
export const MUSIC = 'warm'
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

/** Each shape of the film: its size in points and where its parts stand. `list` is the device whose thread cards it shows,
    and `rest` is where that device stops before the view pulls back to both. */
export const SHAPES = {
  wide: {
    width: 1280,
    height: 720,
    scale: 2,
    list: 'desktop',
    lines: { size: 112, step: 138 },
    say: { words: ['Say it once.'], x: 640, y: 170, size: 84, align: 'center' },
    composer: { x: 640, y: 420, from: 1.66, to: 1.45, slide: 14 },
    lean: 0.11,
    threads: { x: 196, y: 262, scale: 1.32, gap: 24, stem: 112 },
    each: { words: ['A thread for each job.'], x: 160, y: 176, size: 68, align: 'left' },
    asks: { words: ['One has a question.'], x: 160, y: 176, size: 68, align: 'left' },
    anywhere: { words: ['Answer from', 'anywhere.'], x: 84, y: 330, size: 88, align: 'left' },
    phone: { x: 930, y: 44, scale: 0.98, near: 1.2, turn: -9, notice: 1.3, aside: -46 },
    options: { x: 884, scale: 1.36, gap: 11 },
    back: { x: 640, y: 424, scale: 1.32 },
    carries: { words: ['The work carries on.'], x: 640, y: 170, size: 72, align: 'center' },
    merge: { words: ['Checks pass. You merge.'], x: 640, y: 170, size: 72, align: 'center' },
    pocket: { words: ['On your desk and in your pocket.'], x: 640, y: 72, size: 54, align: 'center', later: 3 },
    rest: { x: -204, y: 132, scale: 1 },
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
    lean: 0.035,
    threads: { x: 86, y: 232, scale: 1.17, gap: 18, stem: 42 },
    each: { words: ['A thread for each job.'], x: 74, y: 164, size: 41, align: 'left' },
    asks: { words: ['One has a question.'], x: 74, y: 164, size: 41, align: 'left' },
    anywhere: { words: ['Answer from', 'anywhere.'], x: 270, y: 92, size: 54, align: 'center' },
    phone: { x: 270, y: 178, scale: 0.86, near: 0.96, turn: 0, notice: 1.28, aside: 0 },
    options: { x: 270, scale: 1.36, gap: 9 },
    back: { x: 270, y: 385, scale: 1.3 },
    carries: { words: ['The work', 'carries on.'], x: 270, y: 128, size: 54, align: 'center' },
    merge: { words: ['Checks pass.', 'You merge.'], x: 270, y: 128, size: 54, align: 'center' },
    pocket: { words: ['In your pocket', 'and on your desk.'], x: 270, y: 92, size: 46, align: 'center', later: 3 },
    rest: { x: 100, y: 164, scale: 0.8 },
    devices: { desktop: { x: 24, y: 206, scale: 0.4 }, phone: { x: 300, y: 262, scale: 0.44 } },
    name: { x: 270, y: 282, size: 140 },
  },
}
