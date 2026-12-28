import screens from './scene.json' with { type: 'json' }

/** The home page's scroll scene: what each step says, and where each part of the picture stands in it. */

export type Device = 'desktop' | 'phone'
type Box = number[]
export const pieces = screens.pieces as { [device in Device]: Record<string, Box[]> }
export const [WINDOW, PHONE] = [screens.size.desktop, screens.size.phone] as [number, number][] as [
  [number, number],
  [number, number],
]

/** `screens` are the pictures a reader without the scene gets. */
export const STEPS = [
  {
    title: 'Say it once.',
    body: 'One message asks for three things: remind customers of appointments, fix cut-off receipts and add a yearly price.',
    screens: { desktop: 'message', phone: 'message' },
  },
  {
    title: 'A thread for each job.',
    body: 'Ramu starts three threads, each working in its own repository.',
    screens: { desktop: 'started', phone: 'started' },
  },
  {
    title: 'One has a question.',
    body: 'The receipts are fixed and the reminders are under way. The pricing thread asks what people should get for paying yearly.',
    screens: { desktop: 'asks', phone: 'asks' },
  },
  {
    title: 'Answer from anywhere.',
    body: 'The question is on the phone too. A tap on “Two months free” answers it, and the thread carries on.',
    screens: { phone: 'chosen' },
  },
  {
    title: 'Checks pass. You merge.',
    body: 'All three threads are finished and their pull requests passed every check. The Merge button is yours to press.',
    screens: { phone: 'pull' },
  },
  {
    title: 'On your desk and phone.',
    body: 'The computer and the phone show the same project, with all three threads finished.',
    screens: { desktop: 'done', phone: 'done' },
  },
] as const satisfies { title: string; body: string; screens: { [device in Device]?: string } }[]

/** The part of the scroll, in hundredths, in which each step stands still. */
export const REST = [
  [0, 4],
  [16, 24],
  [36, 44],
  [56, 64],
  [76, 84],
  [96, 100],
] as const

/** Left and top from the middle of the picture, size, and how much of it shows. */
type Pose = [x: number, y: number, scale: number, opacity: number]
type Moment = [at: number, pose: Pose]
/** A part of the picture: its size, and where it stands when. */
export type Actor = { size: [number, number]; moments: Moment[] }

/** One pose for each step, held while the step rests. */
const steps = (...poses: Pose[]): Moment[] =>
  poses.flatMap((pose, index): Moment[] => REST[index]!.map((at): Moment => [at, pose]))
/** Something that stays where it is and shows from one moment to another. */
const shows = (from: number, until = 101, over = 1.5): Moment[] => {
  const pose = (opacity: number): Pose => [0, 0, 1, opacity]
  const moments: Moment[] =
    from > 0
      ? [
          [from, pose(0)],
          [from + over, pose(1)],
        ]
      : [[0, pose(1)]]
  return until > 100 ? moments : [...moments, [until, pose(1)], [until + over, pose(0)]]
}
/** A screen of the phone pushed in from the right, as the app does it. */
const slides = (from: number): Moment[] => [
  [from, [PHONE[0] + 12, 0, 1, 1]],
  [from + 5, [0, 0, 1, 1]],
]
/** The middle of a piece, from the middle of its screen. */
const middle = (device: Device, screen: string, index: number): [number, number] => {
  const [x, y, width, height] = pieces[device][screen]![index] as [number, number, number, number]
  const [wide, high] = device === 'phone' ? PHONE : WINDOW
  return [x + width / 2 - wide / 2, y + height / 2 - high / 2]
}
export const boxOf = (device: Device, screen: string, index: number) => {
  const [, , width, height, radius] = pieces[device][screen]![index] as [number, number, number, number, number]
  return { width, height, radius: Math.min(radius, height / 2) }
}
const sizeOf = (device: Device, screen: string, index = 0): [number, number] => {
  const { width, height } = boxOf(device, screen, index)
  return [width, height]
}

const FRAME: [number, number] = [PHONE[0] + 24, PHONE[1] + 24]
const question = middle('phone', 'question', 0)
const merge = middle('phone', 'pull', 0)
const bubble = middle('phone', 'message', 0)
const cardGap = pieces.desktop.done![1]![1]! - pieces.desktop.done![0]![1]!
const [cardX, cardY] = middle('desktop', 'done', 1)

/** The cards close up to where the app's window has its own, which take over once it is there. */
const home = (y: number): Moment[] => [
  [88, [0, y, 1, 1]],
  [92, [0, y, 1, 1]],
  [95, [0, y, 1, 0]],
]

/**
 * A wide window: 760 by 620 units beside the words. `desk` holds the three cards and the app's window; at the end the
 * window appears around the cards, which stand exactly where its own are, and both move away together.
 */
const wide = {
  message: {
    size: sizeOf('desktop', 'message'),
    moments: steps([0, 0, 1.04, 1], [0, -205, 0.95, 1], [0, -400, 0.8, 0]),
  },
  // Drawn from the top down: the frame around them slides down while they stay where they are.
  stems: {
    size: [760, 620],
    moments: [
      [7, [0, -620, 1, 1]],
      [16, [0, 0, 1, 1]],
      [26, [0, 0, 1, 1]],
      [31, [0, 0, 1, 0]],
    ],
  },
  'stems-in': {
    size: [760, 620],
    moments: [
      [7, [0, 620, 1, 1]],
      [16, [0, 0, 1, 1]],
    ],
  },
  desk: {
    size: [0, 0],
    moments: [
      [88, [0, 0, 1, 1]],
      [96, [72, -50, 0.64, 1]],
    ],
  },
  card1: {
    size: sizeOf('desktop', 'started', 0),
    moments: [
      [6, [75, -190, 0.6, 0]],
      ...steps(
        [75, -190, 0.6, 0],
        [75, -70, 0.8, 1],
        [0, -115, 0.82, 0.55],
        [-60, -420, 0.7, 0],
        [0, -104, 1, 1],
      ).slice(2),
      ...home(-cardGap),
    ],
  },
  card2: {
    size: sizeOf('desktop', 'started', 1),
    moments: [
      [8, [75, -150, 0.6, 0]],
      ...steps([75, -150, 0.6, 0], [75, 14, 0.8, 1], [0, -45, 0.82, 0.55], [-60, -380, 0.7, 0], [0, 0, 1, 1]).slice(2),
      ...home(0),
    ],
  },
  card3: {
    size: sizeOf('desktop', 'started', 2),
    moments: [
      [10, [75, -110, 0.6, 0]],
      ...steps([75, -110, 0.6, 0], [75, 98, 0.8, 1], [0, 65, 1.03, 1], [-90, -200, 0.72, 1], [0, 104, 1, 1]).slice(2),
      ...home(cardGap),
    ],
  },
  window: {
    size: WINDOW,
    moments: [
      [86, [-cardX, -cardY + 1, 1, 0]],
      [90, [-cardX, -cardY + 1, 1, 1]],
    ],
  },
  phone: {
    size: FRAME,
    moments: steps(
      [170, 860, 0.9, 1],
      [170, 860, 0.9, 1],
      [170, 860, 0.9, 1],
      [130, 104, 0.9, 1],
      [240, 0, 0.68, 1],
      [262, 78, 0.5, 1],
    ),
  },
  answer: {
    size: sizeOf('phone', 'question'),
    moments: [
      [50, [...question, 1, 0]],
      [51, [...question, 1, 1]],
      [56, [question[0] - 58, question[1], 1.4, 1]],
      [64, [question[0] - 58, question[1], 1.4, 1]],
      [66.5, [...question, 1, 1]],
      [67, [...question, 1, 0]],
    ],
  },
  merge: {
    size: sizeOf('phone', 'pull'),
    moments: [
      [72, [...merge, 1, 0]],
      [72.5, [...merge, 1, 1]],
      [76, [merge[0] - 30, merge[1] - 12, 1.3, 1]],
      [84, [merge[0] - 30, merge[1] - 12, 1.3, 1]],
      [88, [...merge, 1, 1]],
      [89, [...merge, 1, 0]],
    ],
  },
} satisfies Record<string, Actor>

/** A card on the phone's screen comes forward where it is, then goes back. */
const forward = (screen: string, index: number, at: number, scale: number, back = 4): Moment[] => {
  const place = middle('phone', screen, index)
  const [from, until] = REST[at]!
  return [
    [from - 5, [...place, 1, 0]],
    [from - 4, [...place, 1, 1]],
    [from, [...place, scale, 1]],
    [until, [...place, scale, 1]],
    [until + back, [...place, 1, 1]],
    [until + back + 0.5, [...place, 1, 0]],
  ]
}

/** A narrow one: the phone under the words, as large as fits, with its own cards coming forward. */
const narrow = {
  window: {
    size: WINDOW,
    moments: [
      [86, [-420, -190, 0.4, 0]],
      [96, [-6, -230, 0.4, 1]],
    ],
  },
  phone: {
    size: FRAME,
    moments: steps([0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [84, 90, 0.62, 1]),
  },
  message: {
    size: sizeOf('phone', 'message'),
    moments: [
      [4, [0, -110, 1.22, 1]],
      [8.5, [...bubble, 1, 1]],
      [9.5, [...bubble, 1, 0]],
    ],
  },
  card1: { size: sizeOf('phone', 'started', 0), moments: forward('started', 0, 1, 1.13) },
  card2: { size: sizeOf('phone', 'started', 1), moments: forward('started', 1, 1, 1.13) },
  card3: { size: sizeOf('phone', 'started', 2), moments: forward('started', 2, 1, 1.13) },
  asks: { size: sizeOf('phone', 'asks', 2), moments: forward('asks', 2, 2, 1.14) },
  answer: { size: sizeOf('phone', 'question'), moments: forward('question', 0, 3, 1.3, 2.5) },
  merge: {
    size: sizeOf('phone', 'pull'),
    moments: [
      [70, [...merge, 1, 0]],
      [71, [...merge, 1, 1]],
      [76, [0, 110, 1.35, 1]],
      [84, [0, 110, 1.35, 1]],
      [88, [...merge, 1, 1]],
      [89, [...merge, 1, 0]],
    ],
  },
} satisfies Record<string, Actor>

/** When each picture of a part covers the one before it. The first is always there. */
const fades = {
  'wide-card1-done': shows(68),
  'wide-card2-asks': shows(30),
  'wide-card2-done': shows(68),
  'wide-card3-asks': shows(32, 71),
  'wide-card3-done': shows(70),
  'wide-phone-chosen': shows(53, 101, 1),
  'wide-phone-pull': slides(67),
  'wide-phone-done': shows(89),
  'wide-answer-chosen': shows(53, 101, 1),
  // The screen's own message waits under a patch until the large one has landed on it.
  'narrow-patch': shows(0, 8, 0.5),
  'narrow-phone-started': shows(9.5),
  'narrow-phone-asks': shows(29),
  'narrow-phone-question': shows(48),
  'narrow-phone-chosen': shows(53, 101, 1),
  'narrow-phone-pull': slides(67),
  'narrow-phone-done': slides(86),
  'narrow-answer-chosen': shows(53, 101, 1),
}

const withPrefix = (prefix: string, actors: Record<string, Actor>) =>
  Object.entries(actors).map(([name, actor]): [string, Actor] => [`${prefix}-${name}`, actor])

export const ACTORS: Record<string, Actor> = Object.fromEntries([
  ...withPrefix('wide', wide),
  ...withPrefix('narrow', narrow),
  ...Object.entries(fades).map(([name, moments]): [string, Actor] => [name, { size: [0, 0], moments }]),
  // Each step's color comes in over the one before it.
  ...STEPS.slice(1).map((_, index): [string, Actor] => [
    `sky${index + 2}`,
    { size: [0, 0], moments: shows(REST[index + 1]![0] - 10, 101, 8) },
  ]),
  // The words come and go by scrolling; they only fade on the way.
  ...STEPS.map((_, index): [string, Actor] => {
    const [from, until] = REST[index]!
    const pose = (opacity: number): Pose => [0, 0, 1, opacity]
    const [comes, goes]: Moment[][] = [
      [
        [from - 8, pose(0)],
        [from - 3, pose(1)],
      ],
      [
        [until + 1, pose(1)],
        [until + 6, pose(0)],
      ],
    ]
    return [
      `words${index + 1}`,
      { size: [0, 0], moments: [...(index ? comes! : []), ...(index < STEPS.length - 1 ? goes! : [])] },
    ]
  }),
])

/** How large a part gets. It is drawn that large and made smaller, so its words are sharp when it comes forward. */
export const largest = (name: string) => Math.max(1, ...ACTORS[name]!.moments.map(([, [, , scale]]) => scale))

const round = (value: number) => Math.round(value * 1000) / 1000

/** Only transform and opacity change, so the browser never lays out or paints again while scrolling. */
export const keyframes = () =>
  Object.entries(ACTORS)
    .map(([name, { moments }]) => {
      const moves = moments.some(([, [x, y, scale]]) => x || y || scale !== 1)
      const last = moments.length - 1
      const most = largest(name)
      const frames = moments.map(([at, [x, y, scale, opacity]], index) => {
        const when = [...(index === 0 && at > 0 ? [0] : []), at, ...(index === last && at < 100 ? [100] : [])]
        const move = `transform:translate(calc(${round(x)}*var(--u)),calc(${round(y)}*var(--u))) scale(${round(scale / most)});`
        return `${when.map((each) => `${each}%`).join()}{${moves ? move : ''}opacity:${opacity}}`
      })
      return `@keyframes ${name}{${frames.join('')}}`
    })
    .join('\n')
