// The film's music and effects, made here from sine waves and noise: no recording, sample, generated track or outside
// service is used, so nobody else holds rights in them. They fall under this repository's license.
//
// Every time comes from film-story.mjs, so the sound stays on the picture when the story changes. film.mjs calls makeSound.
import { writeFileSync } from 'node:fs'
import { ARRIVALS, BEAT, HOP, HOPS, LENGTH, TIMES as T } from './film-story.mjs'

const RATE = 48_000
const SAMPLES = Math.round(LENGTH * RATE)
const BAR = BEAT * 4
const TAU = 2 * Math.PI
const hz = (note) => 440 * 2 ** ((note - 69) / 12)
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const ramp = (time, from, to) => clamp((time - from) / (to - from))

/** The same noise at every run. */
function noise(seed) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0
    return state / 2 ** 31
  }
}

const track = () => [new Float32Array(SAMPLES), new Float32Array(SAMPLES)]

/** Adds a sound of one channel to a track, placed between left (-1) and right (1). */
function add(to, at, length, pan, wave) {
  const first = Math.max(0, Math.round(at * RATE))
  const last = Math.min(SAMPLES, Math.round((at + length) * RATE))
  const angle = ((pan + 1) * Math.PI) / 4
  const [left, right] = [Math.cos(angle), Math.sin(angle)]
  for (let index = first; index < last; index++) {
    const time = index / RATE - at
    // Every sound starts and ends in silence, so none of them clicks.
    const value = wave(time) * Math.min(1, time / 0.002) * Math.min(1, (length - time) / 0.01)
    to[0][index] += value * left
    to[1][index] += value * right
  }
}

/** A filter that follows a moving frequency; gives the low, middle and high part of the sound. */
function filter() {
  let low = 0
  let band = 0
  return (input, frequency, width = 1) => {
    const step = 2 * Math.sin((Math.PI * Math.min(frequency, 7000)) / RATE)
    low += step * band
    const high = input - low - width * band
    band += step * high
    return { low, band, high }
  }
}

// Instruments. Each plays one note into a track.
const keys = (to, at, note, level, pan = 0, length = 3.2) => {
  const f = hz(note)
  add(to, at, length, pan, (t) => {
    const body = Math.sin(TAU * f * t + 0.9 * Math.exp(-t * 3.2) * Math.sin(TAU * f * t))
    const tine = 0.16 * Math.exp(-t * 14) * Math.sin(TAU * f * 7 * t)
    return level * (body + tine) * Math.exp(-t * 1.25) * Math.min(1, t / 0.006)
  })
}
const mallet = (to, at, note, level, pan = 0) => {
  const f = hz(note)
  add(to, at, 1.1, pan, (t) => {
    const bar = Math.sin(TAU * f * t) * Math.exp(-t * 5.5)
    return level * (bar + 0.22 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t * 22)) * Math.min(1, t / 0.003)
  })
}
const bell = (to, at, note, level, pan = 0, length = 2.6) => {
  const f = hz(note)
  add(to, at, length, pan, (t) => {
    const shine = 0.7 * Math.exp(-t * 5) * Math.sin(TAU * f * 2 * t)
    return 0.72 * level * Math.sin(TAU * f * t + shine) * Math.exp(-t * 2.3) * Math.min(1, t / 0.004)
  })
}
const bass = (to, at, note, level, length) => {
  const f = hz(note)
  // The second and third harmonic carry the line on a phone, which cannot play the lowest one.
  add(to, at, length, 0, (t) => {
    const tone = Math.sin(TAU * f * t) + 0.42 * Math.sin(TAU * f * 2 * t) + 0.16 * Math.sin(TAU * f * 3 * t)
    return 0.8 * level * tone * Math.exp(-t * 0.9) * Math.min(1, t / 0.012) * Math.min(1, (length - t) / 0.08)
  })
}
const pad = (to, at, notes, level, length) => {
  notes.forEach((note, index) => {
    for (const [detune, pan] of [
      [-0.05, -0.7],
      [0.05, 0.7],
    ]) {
      const f = hz(note + detune)
      const start = index * 1.7
      add(to, at, length, pan, (t) => {
        const wave = Math.sin(TAU * f * t + start) + 0.3 * Math.sin(TAU * f * 2 * t) + 0.12 * Math.sin(TAU * f * 3 * t)
        return level * wave * Math.min(1, t / 0.7) * Math.min(1, (length - t) / 0.9)
      })
    }
  })
}
const kick = (to, at, level) =>
  add(to, at, 0.32, 0, (t) => level * Math.sin(TAU * (52 * t + 2.6 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 13))
const brush = (to, at, level, frequency, fall, pan, seed) => {
  const random = noise(seed)
  const shape = filter()
  add(to, at, 0.22, pan, (t) => level * shape(random(), frequency, 0.9).band * Math.exp(-t * fall))
}
/** Air that moves past: noise through a filter that travels from one frequency to another. */
const whoosh = (to, at, length, [from, over], level, [left, right], seed) => {
  const random = noise(seed)
  const shapes = [filter(), filter()]
  const angle = (t) => ((left + (right - left) * (t / length) + 1) * Math.PI) / 4
  for (const channel of [0, 1]) {
    const only = [new Float32Array(SAMPLES), new Float32Array(SAMPLES)]
    add(only, at, length, 0, (t) => {
      const part = t / length
      const swell = Math.sin(Math.PI * part ** 0.8) ** 2
      const place = channel ? Math.sin(angle(t)) : Math.cos(angle(t))
      return level * swell * place * shapes[channel](random(), from * (over / from) ** part, 0.8).band
    })
    for (let index = Math.floor(at * RATE); index < Math.min(SAMPLES, (at + length) * RATE); index++)
      to[channel][index] += only[0][index] * Math.SQRT2
  }
}
/** The dot touching down: a short round tone that bends up into its note. */
const drop = (to, at, note, level, pan = 0) => {
  const f = hz(note)
  add(
    to,
    at,
    0.4,
    pan,
    (t) => level * Math.sin(TAU * (f * t - ((f * 0.35) / 45) * (1 - Math.exp(-t * 45)))) * Math.exp(-t * 11),
  )
}
const press = (to, at, level, pan = 0) => {
  brush(to, at, level * 1.7, 1700, 80, pan, 77)
  add(to, at, 0.12, pan, (t) => level * 0.55 * Math.sin(TAU * 330 * t) * Math.exp(-t * 42))
}

/** Letters are typed in words, and one soft key is heard for each. */
const KEYS = 13
/** What is heard and when: film-sound.mjs plays these, and the same list checks the sound against the picture. */
export const CUES = [
  ...HOPS.map((at, index) => ({
    at: at + HOP * 0.86,
    name: 'hop',
    play: (to, at) => drop(to, at, [69, 71, 74][index], 0.2),
  })),
  { at: T.gather + 0.2, name: 'gather', play: (to, at) => drop(to, at, 66, 0.2) },
  ...Array.from({ length: KEYS }, (_, index) => ({
    at: T.typing[0] + ((index + (index % 3) * 0.18) / KEYS) * (T.typing[1] - T.typing[0]),
    name: 'key',
    play: (to, at) =>
      brush(to, at, 0.15 + (index % 4) * 0.02, 2100 + (index % 5) * 170, 75, (index / KEYS - 0.5) * 0.5, 100 + index),
  })),
  {
    at: T.send,
    name: 'send',
    play: (to, at) => {
      press(to, at, 0.2, 0.2)
      drop(to, at + 0.02, 62, 0.2, 0.15)
      whoosh(to, at, 0.95, [360, 1900], 0.28, [0.4, -0.4], 5)
    },
  },
  ...ARRIVALS.map((at, index) => ({
    at,
    name: 'card',
    play: (to, at) => mallet(to, at, [66, 69, 74][index], 0.14, (index - 1) * 0.3),
  })),
  { at: T.finished, name: 'check', play: (to, at) => bell(to, at, 74, 0.15, -0.15) },
  {
    at: T.asking,
    name: 'question',
    play: (to, at) => {
      bell(to, at + 0.02, 71, 0.18, 0.1)
      bell(to, at + 0.02 + BEAT / 2, 76, 0.18, 0.1)
    },
  },
  {
    at: T.phone,
    name: 'phone',
    play: (to, at) => {
      whoosh(to, at, 0.8, [340, 1300], 0.24, [-0.4, 0.2], 6)
      whoosh(to, at + 0.22, 0.6, [600, 2100], 0.24, [0.1, 0.5], 7)
    },
  },
  { at: T.answer, name: 'tap', play: (to, at) => press(to, at, 0.2, 0.3) },
  {
    at: T.choice,
    name: 'tap',
    play: (to, at) => {
      press(to, at, 0.2, 0.2)
      drop(to, at + 0.02, 74, 0.13, 0.2)
    },
  },
  {
    at: T.submit,
    name: 'tap',
    play: (to, at) => {
      press(to, at, 0.2, 0.3)
      whoosh(to, T.back, 0.95, [360, 2000], 0.24, [0.4, -0.3], 8)
    },
  },
  { at: T.second, name: 'check', play: (to, at) => bell(to, at, 78, 0.15) },
  { at: T.third, name: 'check', play: (to, at) => bell(to, at, 81, 0.16, 0.15) },
  { at: T.pull, name: 'pull back', play: (to, at) => whoosh(to, at, 1.15, [1900, 480], 0.34, [0, 0.45], 9) },
  { at: T.leave, name: 'gather', play: (to, at) => whoosh(to, at, 0.62, [360, 1900], 0.28, [0.2, 0], 10) },
  {
    at: T.name,
    name: 'logo',
    play: (to, at) => {
      drop(to, at, 62, 0.2)
      ;[74, 78, 81, 86].forEach((note, index) =>
        bell(to, at + (index * BEAT) / 4, note, 0.13, (index - 1.5) * 0.25, 3.4),
      )
    },
  },
]

// Harmony: one chord for each bar, from D major. The question leaves it open; the name closes it.
const D = { root: 38, notes: [57, 61, 64, 66] }
const G = { root: 43, notes: [59, 62, 66, 69] }
const Bm = { root: 47, notes: [57, 62, 66, 73] }
const Em = { root: 40, notes: [55, 59, 62, 66] }
const A = { root: 45, notes: [59, 62, 64, 67] }
const AcrossC = { root: 37, notes: [57, 61, 64, 69] }

const LEVELS = { warm: 1, bright: 1.22 }
/** The music starts low, grows when the work starts and once more when all of it is done. */
const swell = (time) =>
  0.8 +
  0.1 * ramp(time, T.send - 1, T.send) +
  0.12 * ramp(time, T.back - 0.5, T.back + 1) +
  0.1 * ramp(time, T.devices - 1, T.pull)

/** How full the music is: few voices at first, all of them while the work runs, held back during the question. */
const moving = (time) => (time >= T.send && time < T.asking) || (time >= T.back && time < T.leave)

const SONGS = {
  /** Electric piano over a pad, with a slow, soft beat. */
  warm(music, wet) {
    const chords = [D, G, Bm, G, Em, A, D, Bm, G, A]
    const melody = [
      [],
      [
        [2.5, 78],
        [3, 76],
      ],
      [[2.5, 74]],
      [
        [0.5, 74],
        [1, 76],
        [2.5, 78],
      ],
      [[2.5, 71]],
      [
        [2, 69],
        [3, 71],
      ],
    ]
    melody.push(
      [
        [1, 78],
        [1.5, 76],
        [2.5, 74],
      ],
      [
        [1, 74],
        [2.5, 76],
        [3, 78],
      ],
      [
        [1, 81],
        [2.5, 78],
      ],
      [
        [1, 76],
        [2, 74],
        [3, 76],
      ],
    )
    chords.forEach(({ root, notes }, bar) => {
      const at = bar * BAR
      const full = moving(at + BAR / 2)
      pad(wet, at - (bar ? 0.35 : 0), notes, bar ? 0.026 : 0.022, BAR + 0.9)
      notes.forEach((note, index) => keys(music, at + index * 0.022, note, 0.075, (index - 1.5) * 0.25))
      if (full)
        notes
          .slice(1)
          .forEach((note, index) => keys(music, at + BEAT * 2.5 + index * 0.016, note, 0.045, (index - 1) * 0.3))
      for (const [beat, note] of melody[bar]) keys(wet, at + beat * BEAT, note, 0.055, 0.2, 2.4)
      if (bar) bass(music, at, root, 0.15, full ? BEAT * 2.4 : BAR)
      if (full) bass(music, at + BEAT * 2.5, root + (bar % 2 ? 7 : 0), 0.11, BEAT * 1.4)
    })
    for (let step = 0; step * (BEAT / 2) < T.leave; step++) {
      const at = step * (BEAT / 2)
      if (!moving(at)) continue
      if (step % 4 === 0) kick(music, at, 0.24)
      if (step % 4 === 2) brush(music, at, 0.17, 2100, 26, 0.1, 300 + step)
      brush(music, at, step % 2 ? 0.075 : 0.045, 6200, 48, -0.35, 500 + step)
    }
  },
  /** Mallets that keep moving over a plucked bass, lighter and quicker. */
  bright(music, wet) {
    const chords = [D, AcrossC, Bm, G, Em, A, D, AcrossC, G, A]
    const figure = [0, 2, 1, 3, 2, 1, 3, 2]
    chords.forEach(({ root, notes }, bar) => {
      const at = bar * BAR
      pad(wet, at - (bar ? 0.3 : 0), notes, 0.015, BAR + 0.8)
      for (let step = 0; step < 8; step++) {
        const when = at + (step * BEAT) / 2
        const full = moving(when)
        if (!full && step % 2 && bar !== 1) continue
        mallet(
          music,
          when,
          notes[figure[step]] + 12,
          (step % 4 ? 0.07 : 0.095) * (full ? 1 : 0.85),
          step % 2 ? 0.4 : -0.4,
        )
        if (full && step % 4 === 3) mallet(wet, when + BEAT / 4, notes[figure[(step + bar) % 8]] + 24, 0.028, 0.1)
      }
      const line = moving(at + BAR / 2) ? [0, 1.5, 2.5, 3.5] : bar ? [0] : []
      line.forEach((beat, index) =>
        bass(
          music,
          at + beat * BEAT,
          root + (index === 2 ? 7 : 0),
          index ? 0.11 : 0.15,
          BEAT * (line.length > 1 ? 0.9 : 3),
        ),
      )
    })
    for (let step = 0; step * (BEAT / 4) < T.leave; step++) {
      const at = step * (BEAT / 4)
      if (!moving(at)) continue
      if (step % 4 === 0) kick(music, at, 0.22)
      if (step % 8 === 4) brush(music, at, 0.2, 2500, 34, 0.05, 300 + step)
      if (step % 4 === 2) brush(music, at, 0.085, 6500, 60, 0.35, 500 + step)
    }
  },
}
/** The last chord, under the name. */
function close(music, wet) {
  const at = T.name + BEAT
  pad(wet, T.leave - 0.2, [57, 62, 64, 69], 0.022, 1.4)
  bass(music, at, 38, 0.17, 3)
  ;[50, 57, 62, 66, 69, 76].forEach((note, index) =>
    keys(music, at + index * 0.03, note, 0.075, (index - 2.5) * 0.18, 3.2),
  )
  pad(wet, at - 0.3, [62, 66, 69], 0.024, 3.2)
}

/** A small room: eight delays of different lengths that feed one another. */
function room(dry) {
  const out = track()
  const lengths = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797]
  const lines = lengths.map((length) => new Float32Array(length))
  const damped = new Float32Array(8)
  for (let index = 0; index < SAMPLES; index++) {
    const heard = lines.map((line, each) => line[index % lengths[each]])
    const sum = heard.reduce((total, value) => total + value, 0) / 4
    for (let each = 0; each < 8; each++) {
      damped[each] += 0.42 * (heard[each] - sum - damped[each])
      lines[each][index % lengths[each]] = dry[each % 2][index] * 0.35 + damped[each] * 0.8
    }
    out[0][index] = heard[0] - heard[2] + heard[4] - heard[6]
    out[1][index] = heard[1] - heard[3] + heard[5] - heard[7]
  }
  return out
}

/** Writes the sound with one of the songs, as a 32-bit WAV file; `only` leaves out the other part. */
export function makeSound(song, file, only) {
  const [music, wet, effects] = [track(), track(), track()]
  if (only !== 'effects') {
    SONGS[song](music, wet)
    close(music, wet)
  }
  if (only !== 'music') for (const { at, play } of CUES) play(effects, at)
  for (const part of [...music, ...wet])
    part.forEach((value, index) => (part[index] = value * LEVELS[song] * swell(index / RATE)))
  const send = track()
  for (const channel of [0, 1])
    for (let index = 0; index < SAMPLES; index++)
      send[channel][index] = 0.22 * music[channel][index] + 0.7 * wet[channel][index] + 0.3 * effects[channel][index]
  const space = room(send)
  const data = Buffer.alloc(44 + SAMPLES * 8)
  data.write('RIFF', 0)
  data.writeUInt32LE(36 + SAMPLES * 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(3, 20)
  data.writeUInt16LE(2, 22)
  data.writeUInt32LE(RATE, 24)
  data.writeUInt32LE(RATE * 8, 28)
  data.writeUInt16LE(8, 32)
  data.writeUInt16LE(32, 34)
  data.write('data', 36)
  data.writeUInt32LE(SAMPLES * 8, 40)
  for (let index = 0; index < SAMPLES; index++) {
    const time = index / RATE
    const edge = ramp(time, 0, 0.03) * (1 - ramp(time, LENGTH - 0.9, LENGTH - 0.05)) ** 2
    for (const channel of [0, 1]) {
      const value = music[channel][index] + wet[channel][index] + effects[channel][index] + 0.55 * space[channel][index]
      data.writeFloatLE(value * edge, 44 + index * 8 + channel * 4)
    }
  }
  writeFileSync(file, data)
}
export const SONG_NAMES = Object.keys(SONGS)
