/** The world itself: the plot, bodies, weather and the passing of time. Plain data, mutated in place. */

import type { Character, Tile, Urgency, World } from '../shared/types.ts'
import { inBed } from './beds.ts'
import { START_MINUTES, clockOf, inWorldDay } from './clock.ts'
import { homeless } from './people.ts'

export const PIP_ID = 'pip'

const MAX_EVENTS = 50
const TREES = 6

// Per in-world hour.
const HUNGER_AWAKE = 0.06
const HUNGER_ASLEEP = 0.02
const TIRED_AWAKE = 0.05
const REST_IN_BED = 0.12
const REST_OPEN = 0.08
const REST_OPEN_WET = 0.06
const MOOD_KEEP = 0.9
const WAKE_AT = 0.05
const WAKE_MOOD = 0.1
const WAKE_OUT_MOOD = -0.05
const WAKE_OUT_WET_MOOD = -0.15
/** A morning on which others have no home. */
const MINDED_MOOD = -0.15
const HARD_RAIN = 2
const STORM = 3
// Chance each hour that the weather worsens or clears, by current state. Left alone it settles to about 60% dry, 25% drizzle, 10% rain, 5% storm.
const RAIN_WORSEN = [1 / 12, 0.08, 0.1, 0]
const RAIN_CLEAR = [0, 0.2, 0.2, 0.2]

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Seeded random number in [0, 1). Advances world.rng, so a world replays identically. */
export function random(world: World): number {
  const a = (world.rng + 0x6d2b79f5) | 0
  world.rng = a
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function character(world: World, id: string): Character {
  const found = world.characters.find((c) => c.id === id)
  if (!found) throw new Error(`No character with id ${id}`)
  return found
}

/** speech is kept apart so that what happened can reach back past it, while the watch page still shows it. */
export function addEvent(world: World, text: string, speech?: boolean, by?: string): void {
  const event: World['events'][number] = { minute: world.minutes, text }
  if (speech) event.speech = true
  // Only what a character did itself says who did it; what happened to them, or to the town, has no actor.
  if (by) event.by = by
  world.events.push(event)
  if (world.events.length > MAX_EVENTS) world.events.splice(0, world.events.length - MAX_EVENTS)
}

export function urgency(level: number): Urgency {
  if (level < 0.3) return 'satisfied'
  if (level < 0.6) return 'mild'
  if (level < 0.85) return 'strong'
  return 'urgent'
}

export function createWorld(seed: number): World {
  const world: World = {
    size: 24,
    seed,
    rng: seed | 0,
    minutes: START_MINUTES,
    rain: 0,
    features: [
      { id: 'f1', kind: 'berry_bush', name: 'the berry bush', at: { x: 8, y: 9 } },
      { id: 'f2', kind: 'hollow_tree', name: 'the hollow tree', at: { x: 14, y: 8 } },
      { id: 'f3', kind: 'pond', name: 'the pond', at: { x: 11, y: 15 } },
    ],
    buildings: [],
    characters: [],
    events: [],
    notes: [],
    populationLimit: 0,
    weatherHeldUntil: 0,
    pictures: [],
    notices: [],
    noticesSeen: {},
    uses: {},
    wokeOut: [],
    nextId: 4,
  }
  const start: Tile = { x: 12, y: 12 }
  const taken = new Set([...world.features.map((f) => `${f.at.x},${f.at.y}`), `${start.x},${start.y}`])
  while (world.features.length < 3 + TREES) {
    const at = { x: 1 + Math.floor(random(world) * (world.size - 2)), y: 1 + Math.floor(random(world) * (world.size - 2)) }
    const key = `${at.x},${at.y}`
    if (taken.has(key)) continue
    taken.add(key)
    world.features.push({ id: `f${world.nextId++}`, kind: 'tree', name: 'a tree', at })
  }
  world.characters.push({
    id: PIP_ID,
    name: 'Pip',
    tier: 'origin',
    at: start,
    body: { hunger: 0.2, tiredness: 0.1, mood: 0 },
    asleep: false,
    busyUntil: 0,
    doing: 'idle',
    said: '',
    saidAt: 0,
    queue: [],
    queueTurn: 0,
    homeId: null,
    look: null,
    sheet: null,
    talk: [],
    sleepsAt: null,
    wetSleep: false,
    stormSleep: false,
    nightsOut: 0,
    outDay: -1,
    mindedDay: -1,
  })
  return world
}

/** How stage 3 told the whole town of a refused move. A refusal is no longer an event, and must not be read as one. */
export const STAGE3_REFUSAL = /^.+ tried .+ and it did not work$/

/** Fills in whatever a world saved by an older version lacks, and drops stage 3's refusal events. Mutates and returns the same world. */
export function migrateWorld(world: World): World {
  world.events = world.events.filter((event) => !STAGE3_REFUSAL.test(event.text))
  world.notes ??= []
  world.populationLimit ??= 0
  world.weatherHeldUntil ??= 0
  world.pictures ??= []
  world.notices ??= []
  world.noticesSeen ??= {}
  world.uses ??= {}
  world.wokeOut ??= []
  for (const b of world.buildings) {
    b.facility ??= null
    b.builtBy ??= 'origin'
    b.closed ??= false
    b.repairLeft ??= 0
  }
  for (const c of world.characters) {
    c.homeId ??= null
    c.look ??= null
    c.sheet ??= null
    c.sleepsAt ??= null
    c.wetSleep ??= false
    c.stormSleep ??= false
    c.nightsOut ??= 0
    c.outDay ??= -1
    c.mindedDay ??= -1
    // What a stage 3 character had heard is shown once more, as new.
    const old = c as Character & { heard?: { from: string; text: string; minute: number; toYou: boolean }[] }
    // Restamped to now so that a thread older than two hours is still seen once.
    c.talk ??= (old.heard ?? []).map((h) => ({ from: h.from, mine: false, to: null, toYou: h.toYou, text: h.text, minute: world.minutes, fresh: true }))
    delete old.heard
  }
  return world
}

/** How much rest an hour of sleep brings, where they sleep and in the weather as it is. */
function restPerHour(world: World, c: Character): number {
  if (inBed(world, c)) return REST_IN_BED
  return world.rain >= HARD_RAIN ? REST_OPEN_WET : REST_OPEN
}

/**
 * Takes in the morning, once in an in-world day, and says whether it weighs. The day counts as taken in either way:
 * someone who loses a home later in it is minded the next morning.
 */
function mindsMorning(world: World, c: Character): boolean {
  const day = inWorldDay(world.minutes)
  if (c.tier !== 'origin' || c.mindedDay === day) return false
  c.mindedDay = day
  return homeless(world).length > 0
}

/** Ends a sleep. A bed lifts and ends a run of nights out; the open weighs, and a night out is counted once a day. */
function wake(world: World, c: Character): void {
  const out = !inBed(world, c)
  const change = !out ? WAKE_MOOD : c.wetSleep ? WAKE_OUT_WET_MOOD : WAKE_OUT_MOOD
  // A bad morning takes the place of what waking brings; it is not added to a bad night.
  c.body.mood = clamp(c.body.mood + (mindsMorning(world, c) ? Math.min(change, MINDED_MOOD) : change), -1, 1)
  if (!out) {
    c.nightsOut = 0
    c.outDay = -1
  } else {
    // The calendar's day, not the town's: most wake near 06:00, where two mornings could fall in one town day.
    const day = clockOf(world.minutes).day
    if (c.outDay !== day) {
      c.nightsOut += 1
      c.outDay = day
      world.wokeOut.push({ characterId: c.id, nights: c.nightsOut, wet: c.wetSleep, storm: c.stormSleep })
    }
  }
  c.asleep = false
  c.sleepsAt = null
  c.wetSleep = false
  c.stormSleep = false
  c.doing = 'idle'
  c.busyUntil = world.minutes
  addEvent(world, `${c.name} woke up`, false, c.id)
}

function drift(world: World, c: Character, hours: number): void {
  const body = c.body
  if (c.asleep) {
    body.hunger = clamp(body.hunger + HUNGER_ASLEEP * hours, 0, 1)
    body.tiredness = clamp(body.tiredness - restPerHour(world, c) * hours, 0, 1)
    if (world.rain >= HARD_RAIN) c.wetSleep = true
    if (world.rain >= STORM) c.stormSleep = true
  } else {
    body.hunger = clamp(body.hunger + HUNGER_AWAKE * hours, 0, 1)
    body.tiredness = clamp(body.tiredness + TIRED_AWAKE * hours, 0, 1)
  }
  body.mood = clamp(body.mood * MOOD_KEEP ** hours, -1, 1)

  if (c.asleep && body.tiredness <= WAKE_AT) {
    wake(world, c)
  } else if (!c.asleep && c.doing !== 'idle' && world.minutes >= c.busyUntil) {
    c.doing = 'idle'
  }
}

/** Moves the world forward. Mutates it. */
export function advance(world: World, minutes: number): void {
  let left = minutes
  while (left > 1e-9) {
    const dt = Math.min(1, left)
    const hourBefore = Math.floor(world.minutes / 60)
    const dayBefore = inWorldDay(world.minutes)
    world.minutes += dt
    left -= dt
    for (const c of world.characters) drift(world, c, dt / 60)
    if (inWorldDay(world.minutes) !== dayBefore) {
      // Six o'clock. Whoever sleeps through it meets the morning on waking.
      for (const c of world.characters) if (!c.asleep && mindsMorning(world, c)) c.body.mood = clamp(c.body.mood + MINDED_MOOD, -1, 1)
    }
    // The owner's weather holds for a while before it drifts again.
    if (Math.floor(world.minutes / 60) > hourBefore && world.minutes > world.weatherHeldUntil) {
      // One draw decides worse, better or the same, so the weather only ever moves one step.
      const roll = random(world)
      if (roll < RAIN_WORSEN[world.rain]) world.rain = (world.rain + 1) as World['rain']
      else if (roll < RAIN_WORSEN[world.rain] + RAIN_CLEAR[world.rain]) world.rain = (world.rain - 1) as World['rain']
    }
  }
}
