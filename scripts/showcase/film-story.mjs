// When everything in the film happens, in seconds. film.html draws it and film.mjs turns it into files.

export const LENGTH = 30.5
/** The moment each shape's poster shows. The tall one is seen small, so it is the phone's own. */
export const POSTERS = { wide: 13.4, tall: 18.5 }

/** What each device shows from a time on: a still from film-shots.mjs. */
export const DESKTOP = [
  [0, 'empty'],
  [6.5, 'typed'],
  [7.1, 'sent'],
  [8.2, 'started'],
  [11.2, 'one-done'],
  [12.6, 'asking'],
  [19.9, 'answered'],
  [22.4, 'two-done'],
  [24, 'done'],
]
export const PHONE = [
  [0, 'empty'],
  [7.3, 'sent'],
  [8.35, 'started'],
  [11.3, 'one-done'],
  [12.75, 'asking'],
  [16.4, 'question'],
  [17.9, 'chosen'],
  [19.7, 'answered'],
  [22.5, 'two-done'],
  [24.1, 'done'],
]
export const TYPED = [1.9, 6.4]
export const TAPS = [
  [7, 'desktop', 'send'],
  [16.3, 'phone', 'answer'],
  [17.8, 'phone', 'choice'],
  [19.5, 'phone', 'submit'],
]
export const CAPTIONS = [
  [0.4, 6.9, 'Say it once.'],
  [8, 12.4, 'A thread starts for each job.'],
  [12.7, 15.7, 'One has a question.'],
  [15.9, 19.8, 'Answer from your phone.'],
  [20.4, 23.7, 'The work carries on.'],
  [24, 27.2, 'Checks pass. You merge.'],
]
/** Where the camera goes, from when and for how long; it rests in between. */
export const CAMERA = [
  { view: 'both', from: 0, for: 0.01 },
  { view: 'message', from: 0.7, for: 1.3 },
  { view: 'threads', from: 7, for: 1.4 },
  { view: 'phone', from: 13.6, for: 1.6 },
  { view: 'threads', from: 20, for: 1.5 },
  { view: 'both', from: 25.2, for: 1.6 },
]
export const END = 27.4

/** Each shape of the film: its size in points, where the phone stands, and what the camera looks at (a point of the
    desktop's own 1440 × 900) in each view. */
export const SHAPES = {
  wide: {
    width: 1280,
    height: 720,
    scale: 2,
    caption: { top: 36, size: 46 },
    middle: { top: 118, bottom: 28 },
    phone: { x: 1236, y: 92, scale: 0.94 },
    views: {
      both: { x: 818, y: 468, scale: 0.6 },
      message: { x: 845, y: 420, scale: 1.3 },
      threads: { x: 1052, y: 411, scale: 0.88 },
      phone: { x: 1330, y: 343, scale: 1.1 },
    },
  },
  tall: {
    width: 540,
    height: 675,
    scale: 2,
    caption: { top: 34, size: 35 },
    middle: { top: 96, bottom: 18 },
    phone: { x: 830, y: 660, scale: 1.4 },
    views: {
      both: { x: 720, y: 950, scale: 0.295 },
      message: { x: 845, y: 420, scale: 0.7 },
      threads: { x: 850, y: 480, scale: 0.68 },
      phone: { x: 1128, y: 1060, scale: 0.72 },
    },
  },
}
