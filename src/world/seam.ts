/**
 * The seam between the world and a mind. A mind only ever gets a manifest (what this world is and
 * every move it has), an observation (what is true right now), and the result of an act.
 * One table of moves drives all three, so they cannot drift apart.
 */

import { COLOURS, EXTRAS, MARKS, PURPOSES, ROOFS, cleanText, cutText, validateRecipe, workUnits } from '../shared/recipe.ts'
import type { Act, Building, Character, MemoryKind, Purpose, Tile, Urgency, World } from '../shared/types.ts'
import { clockOf } from './clock.ts'
import { FACILITIES, facilityOf } from '../facilities/index.ts'
import { facilitiesNear, tilesFrom } from '../facilities/contract.ts'
import type { Facility, FacilityMove, FacilityServices } from '../facilities/contract.ts'
import { andList, resolveName, same } from '../shared/names.ts'
import { OPEN, OPEN_GROUND, bedAt, bedsFor } from './beds.ts'
import { NOTES_MAX, RESERVED_NAMES, distance, homeless, homesWithRoom, inUse, others, residents, withinHearing } from './people.ts'
import { candidateSites, siteWords } from './sites.ts'
import { addTalk, talkWords, thread } from './talk.ts'
import { townLines } from './town.ts'
import { addEvent, character, clamp, random, urgency } from './world.ts'

export type { Act } from '../shared/types.ts'

/** optional: may be left out of an act; the move then uses its own default. open: choices are shown but not checked; the move resolves the value itself. */
export type ParamSpec = { values?: string[]; hint?: string; role?: 'words'; optional?: boolean; open?: true }
export type MoveSpec = {
  name: string
  label: string
  description: string
  params: Record<string, ParamSpec>
  tier: 'origin' | 'inhabitant'
}
export type Manifest = {
  protocol: 'seedlings/1'
  name: string
  description: string
  glossary: string[]
  stance: string
  /** what is true of every move, said plainly after the stance */
  fact: string
  moves: MoveSpec[]
}
export type Observation = {
  self: {
    name: string
    doing: string
    asleep: boolean
    mood: number
    needs: { hunger: { level: number; urgency: Urgency }; rest: { level: number; urgency: Urgency } }
  }
  clock: string
  environment: string
  room: string
  body: string
  /** the newest 8 that were neither speech nor the character's own doing (by its id), oldest first */
  recentEvents: string[]
  /** moves on offer, with the choices that are true right now; say: more about a setting, added to its hint */
  available: { name: string; params: Record<string, string[]>; say?: Record<string, string> }[]
  /** moves not on offer, each as "name: reason" */
  cannot: string[]
  /** where they live, or that they have no home */
  home: string
  /** how the town stands; empty for inhabitants */
  town: string[]
  /** every other character, nearest first */
  people: string[]
  /** the conversation thread, oldest first; lines not yet seen on a turn end in (new) */
  conversation: string[]
  /** notes within arm's reach */
  notes: string[]
  /** what a facility here shows: pictures on the wall, its hours when shut; then what facilities within hearing show, such as a board's notices */
  here: string[]
}
export type Left = { characterId: string; text: string; kind: MemoryKind }
export type ActResult = {
  success: boolean
  message: string
  moodDelta: number
  minutes: number
  label: string
  /** ids of the characters who heard this move */
  heardBy: string[]
  /** id of the one this move spoke to by name */
  addressed: string | null
  /** memories this move leaves in characters, the actor or others */
  leaves: Left[]
  /** id of a character this move brought to life */
  created: string | null
  /** what was said aloud, for the notice board and for minds that hear it; null for any other move */
  spoken: Spoken | null
}
export type Spoken = { text: string; toId: string | null; hearers: string[]; place: string }

const WALK_MINUTES_PER_TILE = 3
const WANDER_REACH = 5
const MAX_SITES_UNFINISHED = 2
export const RAIN_WORDS = ['dry', 'a thin rain', 'raining hard', 'a storm']
const RECENT_EVENTS = 8
const NAME_MAX = 30
const ABOUT_MAX = 80
export const SPEECH_MAX = 400
export const NOTE_MAX = 400
const WHO_MAX = 300
const KIND_MAX = 40
const LIST_ITEM_MAX = 40
const MAX_TRAITS = 4
const MAX_OTHERS = 3

type Thing = { name: string; at: Tile; describe: string; look: string }
type Offer = { ok: true; params: Record<string, string[]>; say?: Record<string, string> } | { ok: false; reason: string }
type Done = {
  /** event is left out for what the town does not see */
  message: string; moodDelta: number; minutes: number; label: string; event?: string
  heardBy?: string[]; addressed?: string | null; leaves?: Left[]; created?: string | null; spoken?: Spoken | null
  /** said aloud: shown on the watch page, but not among what happened */
  speech?: true
}
type Outcome = { ok: true; done: Done } | { ok: false; reason: string; label?: string }
type MoveDef = {
  spec: MoveSpec
  offer(world: World, c: Character): Offer
  perform(world: World, c: Character, params: Record<string, string>): Outcome
}

export { same } from '../shared/names.ts'
const finished = (b: Building) => b.workLeft === 0
const needsWork = (b: Building) => !finished(b) || b.repairLeft > 0

const PURPOSE_WORDS: Record<Purpose, string> = { home: 'a home', food: 'a place to eat', other: 'a building' }
const FEATURE_LOOKS: Record<string, string> = {
  berry_bush: 'A low bush heavy with dark berries. There are always a few more than you remember.',
  hollow_tree: 'An old tree with a hollow at its foot, dry inside and just big enough to curl up in.',
  pond: 'Still water with the sky in it. Something small moves under the surface.',
  tree: 'A tree. It was here before you were.',
}

/** Everything a character can name as a target. Trees share a name; the nearest one stands for all. */
function things(world: World, c: Character): Thing[] {
  const from = c.at
  const builder = world.characters.find((other) => other.tier === 'origin')?.name ?? 'Someone'
  const list: Thing[] = []
  const byDistance = [...world.features].sort((a, b) => distance(a.at, from) - distance(b.at, from))
  for (const f of byDistance) {
    if (list.some((t) => t.name === f.name)) continue
    list.push({ name: f.name, at: f.at, describe: f.name, look: FEATURE_LOOKS[f.kind] })
  }
  for (const b of world.buildings) {
    const what = b.about || PURPOSE_WORDS[b.purpose]
    const living = residents(world, b).map((r) => r === c ? 'you' : r.name)
    const maker = b.builtBy === 'nobody' ? 'Nobody you know built it.' : c.tier === 'origin' ? 'You built it.' : `${builder} built it.`
    const who = `${maker}${living.length ? ` Home to ${andList(living)}.` : ''}`
    const state = b.closed ? 'closed' : b.repairLeft > 0 ? 'broken' : what
    list.push({
      name: b.name,
      at: b.at,
      describe: finished(b) ? `${b.name} (${state})` : `the building site for ${b.name}`,
      look: finished(b)
        ? `${b.name}: ${what}. ${who}`
        : `The building site for ${b.name}. ${b.workLeft} of ${b.workTotal} parts of the work are still to do.`,
    })
  }
  return list.sort((a, b) => distance(a.at, from) - distance(b.at, from))
}

function away(tiles: number): string {
  if (tiles <= 1) return "in arm's reach"
  if (tiles <= 3) return 'a few steps away'
  if (tiles <= 7) return 'a short walk away'
  if (tiles <= 14) return 'a walk away'
  return 'across the plot'
}

/** Walks the character to a tile and says how long it took. */
function walk(c: Character, to: Tile): number {
  const minutes = distance(c.at, to) * WALK_MINUTES_PER_TILE
  c.at = { x: to.x, y: to.y }
  return minutes
}

/** Where a character is: the thing within a tile of them, or the open ground. */
export function placeOf(world: World, c: Character): string {
  return things(world, c).find((t) => distance(t.at, c.at) <= 1)?.name ?? OPEN_GROUND
}

function find<T extends { name: string }>(list: T[], name: string | undefined): T | undefined {
  return name === undefined ? undefined : list.find((item) => same(item.name, name))
}

/**
 * Makes a new inhabitant from a sheet in the shape create_inhabitant takes, or says why not.
 * Used by Pip's create_inhabitant and by the owner's stranger.
 */
export function bringToLife(
  world: World,
  sheet: Record<string, string>,
  place: { at: Tile; homeId: string | null },
): { ok: true; character: Character } | { ok: false; reason: string } {
  const name = cleanText(sheet.name ?? '', NAME_MAX)
  if (name === '') return { ok: false, reason: 'They need a name.' }
  const taken = [...world.characters, ...world.buildings, ...world.features].some((t) => same(t.name, name)) ||
    RESERVED_NAMES.some((word) => same(word, name))
  if (taken) return { ok: false, reason: `There is already something called ${name}. Choose another name.` }
  const who = cleanText(sheet.who ?? '', WHO_MAX)
  if (who === '') return { ok: false, reason: 'Say who they are in a sentence or two.' }
  const traits = listOf(sheet.traits, MAX_TRAITS)
  if (traits.length === 0) return { ok: false, reason: 'Give them at least one trait.' }
  // Stored as the kit names them: the model may have written "the Blue" for blue.
  const colour = COLOURS.find((x) => same(x, sheet.colour ?? ''))
  const mark = MARKS.find((x) => same(x, sheet.mark ?? ''))
  if (!colour) return { ok: false, reason: `Choose a colour from: ${COLOURS.join(', ')}.` }
  if (!mark) return { ok: false, reason: `Choose a mark from: ${MARKS.join(', ')}.` }
  const character: Character = {
    id: `c${world.nextId++}`, name, tier: 'inhabitant', at: { x: place.at.x, y: place.at.y },
    body: { hunger: 0.2, tiredness: 0.1, mood: 0.1 }, asleep: false, busyUntil: world.minutes, doing: 'idle',
    said: '', saidAt: 0, queue: [], queueTurn: 0, homeId: place.homeId,
    look: { colour, mark },
    sheet: {
      name, you: cleanText(sheet.kind ?? '', KIND_MAX) || 'a small creature', core: who, traits,
      values: listOf(sheet.cares_about, MAX_OTHERS), fears: listOf(sheet.fears, MAX_OTHERS),
    },
    talk: [],
    sleepsAt: null, wetSleep: false, stormSleep: false, nightsOut: 0, outDay: -1, mindedDay: -1,
  }
  world.characters.push(character)
  return { ok: true, character }
}

/** "shy, watchful, , kind" → ['shy', 'watchful', 'kind'], at most max of them. */
function listOf(text: string | undefined, max: number): string[] {
  return (text ?? '').split(',').map((item) => cleanText(item, LIST_ITEM_MAX)).filter((item) => item !== '').slice(0, max)
}

export function uniqueBuildingName(world: World, wanted: string, purpose: Purpose): string {
  const base = wanted || { home: 'the new home', food: 'the new food place', other: 'the new building' }[purpose]
  let name = base
  for (let n = 2; same(name, OPEN_GROUND) || world.buildings.some((b) => same(b.name, name)) || world.features.some((f) => same(f.name, name)); n++) {
    name = `${base} ${n}`
  }
  return name
}

const foodSpots = (world: World, c: Character) =>
  things(world, c).filter(
    (t) => world.features.some((f) => f.kind === 'berry_bush' && f.name === t.name) ||
      world.buildings.some((b) => b.name === t.name && inUse(b) && b.purpose === 'food'),
  )
/** A home in a saved town may bear the open ground's name. The phrase always means the open, so that nobody is left without it. */
const toldApart = (place: { name: string }) => !same(place.name, OPEN_GROUND)
/** Everywhere that has beds, whether or not one is free, open and sound or not. */
const sleepPlaces = (world: World): { name: string; at: Tile; id: string }[] => [
  ...world.features.filter((f) => f.kind === 'hollow_tree'),
  ...world.buildings.filter((b) => b.purpose === 'home' && finished(b)),
].filter(toldApart)
const sleepChoices = (world: World, c: Character) => [...bedsFor(world, c).filter(toldApart).map((b) => b.name), OPEN_GROUND]
/** Homes with room that are not already theirs. */
const claimable = (world: World, c: Character) => homesWithRoom(world).filter((b) => b.id !== c.homeId)
const shutWords = (b: Building) => `${b.name} is ${b.closed ? 'closed' : 'broken'}.`
/** What is said of a choice that names nothing on offer, or more than one thing. */
function misnamed(world: World, key: string, given: string | undefined, choices: string[], matches: string[] = []): string {
  if (given !== undefined && matches.length > 1) return `"${cleanText(given, 40)}" could be ${matches.join(' or ')}. Say which.`
  // Naming a building that is shut or broken gets told so, rather than a list it is missing from.
  // Resolved as choices are, so that "Snug." or a part of the name is found too.
  const shutOnes = world.buildings.filter((b) => finished(b) && !inUse(b))
  const named = given === undefined ? null : resolveName(given, shutOnes.map((b) => b.name))
  const shut = named?.ok ? shutOnes.find((b) => b.name === named.name) : undefined
  if (shut) return shutWords(shut)
  const shown = given === undefined ? 'nothing' : `"${cleanText(given, 40)}"`
  return `For ${key} you gave ${shown}. Choose one of: ${choices.join(', ') || 'nothing is available'}.`
}

/** Places, things and other characters a character can walk to. */
const destinations = (world: World, c: Character): { name: string; at: Tile }[] => [
  ...things(world, c),
  ...others(world, c).map((other) => ({ name: other.name, at: other.at })),
]

/** Said to nobody in particular: "everyone", "all", "anyone" and the like, with any stop after them. */
const EVERYONE = /^(anyone|everyone|everybody|all)[\s.,;:!?'"”’)\]]*$/i

const MOVES: MoveDef[] = [
  {
    spec: {
      name: 'move_to', label: 'walking somewhere', tier: 'inhabitant',
      description: 'Walk to a place, a thing or someone, or wander with nowhere in mind.',
      params: { target: { hint: 'wander, or a place or someone from the list' } },
    },
    offer: (world, c) => ({ ok: true, params: { target: ['wander', ...destinations(world, c).map((t) => t.name)] } }),
    perform(world, c, params) {
      if (same(params.target ?? '', 'wander')) {
        const to = {
          x: clamp(c.at.x + Math.round((random(world) * 2 - 1) * WANDER_REACH), 0, world.size - 1),
          y: clamp(c.at.y + Math.round((random(world) * 2 - 1) * WANDER_REACH), 0, world.size - 1),
        }
        const minutes = Math.max(walk(c, to), WALK_MINUTES_PER_TILE)
        return { ok: true, done: { message: 'You wander a little way and stop somewhere new.', moodDelta: 0, minutes, label: 'wandering', event: `${c.name} wandered about` } }
      }
      const thing = find(destinations(world, c), params.target)!
      const minutes = walk(c, thing.at)
      return { ok: true, done: { message: `You walk to ${thing.name}.`, moodDelta: 0, minutes, label: `walking to ${thing.name}`, event: `${c.name} walked to ${thing.name}` } }
    },
  },
  {
    spec: {
      name: 'eat', label: 'eating', tier: 'inhabitant',
      description: 'Eat at a place that has food. You walk there first if you need to.',
      params: { target: { hint: 'a place to eat from the list' } },
    },
    offer(world, c) {
      if (c.body.hunger < 0.15) return { ok: false, reason: 'you are not hungry' }
      return { ok: true, params: { target: foodSpots(world, c).map((t) => t.name) } }
    },
    perform(world, c, params) {
      const spot = find(foodSpots(world, c), params.target)!
      const minutes = walk(c, spot.at) + 20
      const moodDelta = c.body.hunger >= 0.6 ? 0.2 : 0.05
      c.body.hunger = 0.05
      return { ok: true, done: { message: `You eat at ${spot.name} until you are full.`, moodDelta, minutes, label: `eating at ${spot.name}`, event: `${c.name} ate at ${spot.name}` } }
    },
  },
  {
    spec: {
      name: 'sleep', label: 'sleeping', tier: 'inhabitant',
      description: 'Go to sleep in a bed or on the open ground. You wake when you are rested.',
      params: { target: { hint: 'a place to sleep from the list', open: true } },
    },
    offer(world, c) {
      const sleepy = c.body.tiredness >= 0.3 || (clockOf(world.minutes).night && c.body.tiredness >= 0.15)
      if (!sleepy) return { ok: false, reason: 'you are not tired enough to sleep' }
      return { ok: true, params: { target: sleepChoices(world, c) } }
    },
    perform(world, c, params) {
      // Read over every place to sleep, so that one whose bed has gone is still known by name.
      const places = sleepPlaces(world)
      const given = params.target === undefined ? undefined : String(params.target)
      const found = given === undefined ? null : resolveName(given, [...places.map((p) => p.name), OPEN_GROUND])
      if (!found?.ok) return { ok: false, reason: misnamed(world, 'target', given, sleepChoices(world, c), found?.matches) }
      const spot = find(places, found.name)
      if (!spot) {
        c.asleep = true
        c.sleepsAt = OPEN
        return { ok: true, done: { message: `You lie down on ${OPEN_GROUND} and fall asleep.`, moodDelta: 0, minutes: 0, label: `sleeping on ${OPEN_GROUND}`, event: `${c.name} went to sleep on ${OPEN_GROUND}` } }
      }
      const shut = world.buildings.find((b) => b.id === spot.id && !inUse(b))
      if (shut) return { ok: false, reason: shutWords(shut) }
      const minutes = walk(c, spot.at)
      const bed = bedAt(world, c, spot.id)
      c.asleep = true
      c.sleepsAt = bed ? spot.id : OPEN
      if (!bed) {
        return { ok: true, done: { message: `There is no bed left at ${spot.name}. You lie down in the open beside it and fall asleep.`, moodDelta: 0, minutes, label: `sleeping in the open beside ${spot.name}`, event: `${c.name} went to sleep in the open beside ${spot.name}` } }
      }
      return { ok: true, done: { message: `You settle down at ${spot.name} and fall asleep.`, moodDelta: 0, minutes, label: `sleeping at ${spot.name}`, event: `${c.name} went to sleep at ${spot.name}` } }
    },
  },
  {
    spec: {
      name: 'look_at', label: 'looking closely at something', tier: 'inhabitant',
      description: 'Go and look closely at a place or thing.',
      params: { target: { hint: 'a place or thing from the list' } },
    },
    offer: (world, c) => ({ ok: true, params: { target: things(world, c).map((t) => t.name) } }),
    perform(world, c, params) {
      const thing = find(things(world, c), params.target)!
      const minutes = walk(c, thing.at) + 5
      return { ok: true, done: { message: thing.look, moodDelta: 0, minutes, label: `looking at ${thing.name}`, event: `${c.name} looked closely at ${thing.name}` } }
    },
  },
  {
    spec: {
      name: 'start_building', label: 'starting a building', tier: 'origin',
      description: 'Mark out a new building and decide what it will be. It then needs work before it is finished.',
      params: {
        site: { hint: 'where it goes, from the list' },
        purpose: { values: PURPOSES, hint: 'home is somewhere to sleep, food is somewhere to eat, other is anything else; or a kind of place from WHERE YOU ARE' },
        name: { hint: 'what you call it, a few words' },
        about: { hint: 'what it is for, in your own words' },
        footprint: { values: ['1', '2', '3'], hint: 'how wide, in plots' },
        floors: { values: ['1', '2', '3'] },
        wall: { values: COLOURS },
        roof: { values: ROOFS },
        roof_colour: { values: COLOURS },
        windows: { values: ['0', '1', '2', '3'] },
        sign: { hint: 'a word or two painted on the front, or leave it out' },
        extras: { hint: `any of ${EXTRAS.join(', ')}, separated by commas, or leave it out` },
      },
    },
    offer(world) {
      if (world.buildings.filter((b) => !finished(b)).length >= MAX_SITES_UNFINISHED) {
        return { ok: false, reason: 'you already have two unfinished buildings' }
      }
      const sites = candidateSites(world)
      if (sites.length === 0) return { ok: false, reason: 'there is no room left to build' }
      return {
        ok: true,
        params: { site: sites.map((s) => s.name), purpose: [...PURPOSES, ...FACILITIES.map((f) => f.kind)] },
        say: { site: `what fits: ${sites.map(siteWords).join(', ')}` },
      }
    },
    perform(world, c, params) {
      const site = find(candidateSites(world), params.site)!
      const kind = FACILITIES.find((f) => same(f.kind, params.purpose ?? ''))?.kind ?? null
      const purpose = kind ? 'other' : PURPOSES.find((p) => same(p, params.purpose ?? 'other'))
      if (!purpose) return { ok: false, reason: `"${cleanText(params.purpose, 30)}" is not a purpose. Choose one of: ${PURPOSES.join(', ')}.` }
      const checked = validateRecipe(params)
      if (!checked.ok) return { ok: false, reason: checked.reason }
      const wide = checked.recipe.footprint
      if (wide > site.maxFootprint) {
        const roomy = candidateSites(world).filter((s) => s.maxFootprint >= wide).map((s) => s.name)
        const instead = roomy.length ? `These have room for ${wide}: ${roomy.join(', ')}.` : `None of the places on offer has room for ${wide}.`
        return { ok: false, reason: `There is only room for a footprint of ${site.maxFootprint} at ${site.name}. ${instead}` }
      }
      const name = uniqueBuildingName(world, cleanText(params.name ?? '', NAME_MAX), purpose)
      const minutes = walk(c, site.at) + 30
      const work = workUnits(checked.recipe)
      world.buildings.push({
        id: `b${world.nextId++}`, name, purpose, about: cleanText(params.about ?? '', ABOUT_MAX),
        recipe: checked.recipe, at: { x: site.at.x, y: site.at.y }, workLeft: work, workTotal: work,
        startedDay: clockOf(world.minutes).day, facility: kind, builtBy: 'origin', closed: false, repairLeft: 0,
      })
      return { ok: true, done: { message: `You mark out the ground for ${name}. It needs ${work} spells of work before it is finished.`, moodDelta: 0, minutes, label: `starting ${name}`, event: `${c.name} marked out a building site for ${name}` } }
    },
  },
  {
    spec: {
      name: 'work_on', label: 'building', tier: 'origin',
      description: 'Put an hour of work into a building you have started, or into mending a broken one.',
      params: { target: { hint: 'an unfinished or broken building from the list' } },
    },
    offer(world) {
      const sites = world.buildings.filter(needsWork)
      if (sites.length === 0) return { ok: false, reason: 'there is no unfinished or broken building' }
      return { ok: true, params: { target: sites.map((b) => b.name) } }
    },
    perform(world, c, params) {
      const building = find(world.buildings.filter(needsWork), params.target)!
      const minutes = walk(c, building.at) + 60
      if (finished(building)) {
        building.repairLeft -= 1
        const label = `mending ${building.name}`
        if (building.repairLeft === 0) {
          return { ok: true, done: { message: `You mend ${building.name}. It works again.`, moodDelta: 0.2, minutes, label, event: `${c.name} mended ${building.name}` } }
        }
        return { ok: true, done: { message: `You mend ${building.name}. ${building.repairLeft} more to go.`, moodDelta: 0.03, minutes, label, event: `${c.name} worked on mending ${building.name}` } }
      }
      building.workLeft -= 1
      const label = `working on ${building.name}`
      if (finished(building)) {
        return { ok: true, done: { message: `You finish ${building.name}. It stands.`, moodDelta: building.purpose === 'home' ? 0.4 : 0.3, minutes, label, event: `${c.name} finished building ${building.name}` } }
      }
      return { ok: true, done: { message: `You work on ${building.name}. ${building.workLeft} more to go.`, moodDelta: 0.03, minutes, label, event: `${c.name} worked on ${building.name}` } }
    },
  },
  {
    spec: {
      name: 'change_building', label: 'changing a building', tier: 'origin',
      description: 'Change how a finished building looks. Anything you leave out stays as it is.',
      params: {
        target: { hint: 'a finished building from the list' },
        wall: { values: COLOURS },
        roof: { values: ROOFS },
        roof_colour: { values: COLOURS },
        sign: { hint: 'a word or two painted on the front' },
      },
    },
    offer(world) {
      const done = world.buildings.filter(finished)
      if (done.length === 0) return { ok: false, reason: 'there is no finished building' }
      return { ok: true, params: { target: done.map((b) => b.name) } }
    },
    perform(world, c, params) {
      const building = find(world.buildings.filter(finished), params.target)!
      const changes: Record<string, string> = {}
      for (const key of ['wall', 'roof', 'roof_colour', 'sign']) if (params[key] !== undefined) changes[key] = params[key]
      const checked = validateRecipe(changes, building.recipe)
      if (!checked.ok) return { ok: false, reason: checked.reason }
      const minutes = walk(c, building.at) + 30
      building.recipe = checked.recipe
      return { ok: true, done: { message: `You change ${building.name}. It looks different now.`, moodDelta: 0, minutes, label: `changing ${building.name}`, event: `${c.name} changed how ${building.name} looks` } }
    },
  },
  {
    spec: {
      name: 'pull_down', label: 'pulling a building down', tier: 'origin',
      description: 'Pull down a building, finished or not. It is gone for good.',
      params: { target: { hint: 'a building from the list' } },
    },
    offer(world) {
      if (world.buildings.length === 0) return { ok: false, reason: 'there is no building' }
      return { ok: true, params: { target: world.buildings.map((b) => b.name) } }
    },
    perform(world, c, params) {
      const building = find(world.buildings, params.target)!
      const minutes = walk(c, building.at) + 45
      const turnedOut = residents(world, building)
      world.buildings = world.buildings.filter((b) => b !== building)
      for (const resident of turnedOut) {
        resident.homeId = null
        addEvent(world, `${resident.name} no longer has a home`)
      }
      return { ok: true, done: { message: `You pull down ${building.name}. The ground is bare again.`, moodDelta: 0, minutes, label: `pulling down ${building.name}`, event: `${c.name} pulled down ${building.name}` } }
    },
  },
  {
    spec: {
      name: 'create_inhabitant', label: 'bringing someone to life', tier: 'origin',
      description: 'Bring someone new to life to live in one of your homes. You decide who they are; after that they decide for themselves.',
      params: {
        name: { hint: 'what they are called, one or two words' },
        kind: { hint: 'what sort of creature they are, a few words' },
        who: { hint: 'who they are, a sentence or two, in your own words' },
        traits: { hint: 'two to four, separated by commas' },
        cares_about: { hint: 'one to three things, separated by commas' },
        fears: { hint: 'one to three things, separated by commas' },
        colour: { values: COLOURS },
        mark: { values: MARKS, hint: 'the one thing that sets them apart to look at' },
        home: { hint: 'a home with room, from the list' },
      },
    },
    offer(world) {
      const count = world.characters.filter((other) => other.tier === 'inhabitant').length
      if (count >= world.populationLimit) return { ok: false, reason: 'the town cannot support anyone more yet' }
      const homes = homesWithRoom(world)
      if (homes.length === 0) return { ok: false, reason: 'no home has a free bed for someone new' }
      return { ok: true, params: { home: homes.map((b) => b.name), colour: COLOURS, mark: MARKS } }
    },
    perform(world, c, params) {
      const home = find(homesWithRoom(world), params.home)!
      const born = bringToLife(world, params, { at: home.at, homeId: home.id })
      if (!born.ok) return { ok: false, reason: born.reason }
      const { id, name } = born.character
      const minutes = walk(c, home.at) + 60
      return {
        ok: true,
        done: {
          message: `${name} blinks awake at ${home.name} and looks at you.`, moodDelta: 0.2, minutes,
          label: `bringing ${name} to life`, event: `${c.name} made ${name}, who will live at ${home.name}`,
          created: id,
          leaves: [
            { characterId: c.id, text: `I made ${name}. They live at ${home.name}.`, kind: 'person' },
            { characterId: id, text: `I opened my eyes at ${home.name}, and ${c.name} was there.`, kind: 'moment' },
          ],
        },
      }
    },
  },
  {
    spec: {
      name: 'offer_home', label: 'offering someone a home', tier: 'origin',
      description: 'Offer someone near you who has no home a place to live.',
      params: {
        who: { hint: 'someone near you with no home' },
        home: { hint: 'a home with room, from the list' },
      },
    },
    offer(world, c) {
      const needy = homeless(world)
      const homes = homesWithRoom(world)
      // Said first, wherever they are: walking over to them would change nothing.
      if (needy.length > 0 && homes.length === 0) return { ok: false, reason: 'no home has a free bed' }
      const near = withinHearing(world, c).filter((other) => needy.includes(other))
      if (near.length === 0) return { ok: false, reason: 'nobody near needs a home' }
      return { ok: true, params: { who: near.map((other) => other.name), home: homes.map((b) => b.name) } }
    },
    perform(world, c, params) {
      const who = find(withinHearing(world, c), params.who)!
      const home = find(homesWithRoom(world), params.home)!
      who.homeId = home.id
      return {
        ok: true,
        done: {
          message: `${who.name} will live at ${home.name}.`, moodDelta: 0.2, minutes: 10, label: `offering ${who.name} a home`,
          event: `${c.name} offered ${who.name} a home at ${home.name}`,
          leaves: [
            { characterId: c.id, text: `I gave ${who.name} a home at ${home.name}.`, kind: 'person' },
            { characterId: who.id, text: `${c.name} gave me a home at ${home.name}.`, kind: 'person' },
          ],
        },
      }
    },
  },
  {
    spec: {
      name: 'claim_home', label: 'taking a home', tier: 'origin',
      description: 'Make a home with room your own, from wherever you are. If you have one already, you give it up.',
      params: { home: { hint: 'a home with room, from the list' } },
    },
    offer(world, c) {
      const homes = claimable(world, c)
      if (homes.length === 0) return { ok: false, reason: c.homeId === null ? 'no home has a free bed' : 'no other home has a free bed' }
      return { ok: true, params: { home: homes.map((b) => b.name) } }
    },
    perform(world, c, params) {
      const home = find(claimable(world, c), params.home)!
      c.homeId = home.id
      return {
        ok: true,
        done: {
          message: `You will live at ${home.name}.`, moodDelta: 0, minutes: 10, label: 'taking a home', event: `${c.name} will live at ${home.name}`,
          leaves: [{ characterId: c.id, text: `I live at ${home.name} now.`, kind: 'moment' }],
        },
      }
    },
  },
  {
    spec: {
      name: 'speak', label: 'saying something out loud', tier: 'inhabitant',
      description: 'Say something out loud, to someone near or to whoever is listening. Everyone near enough hears it.',
      params: {
        to: { hint: 'anyone, or someone near enough to hear you', optional: true, open: true },
        text: { role: 'words', hint: `what you say, at most ${SPEECH_MAX} characters` },
      },
    },
    offer: (world, c) => ({ ok: true, params: { to: ['anyone', ...withinHearing(world, c).map((other) => other.name)] } }),
    perform(world, c, params) {
      const text = cutText(params.text ?? '', SPEECH_MAX)
      if (text === '') return { ok: false, reason: 'Nothing was said: there were no words. Put them in "text".' }
      const hearers = withinHearing(world, c)
      // The name is read over everyone in town. Words are said aloud whoever is near; only who hears them depends on that.
      const given = (params.to ?? '').trim()
      const found = given === '' || EVERYONE.test(given) ? null : resolveName(given, others(world, c).map((other) => other.name))
      const named = found?.ok ? find(others(world, c), found.name)! : null
      const to = named && hearers.includes(named) ? named : null
      const notes: string[] = []
      if (found && !found.ok && found.matches.length === 0) notes.push(`There is nobody here called ${cleanText(given, 40)}.`)
      if (named && !to) notes.push(named.asleep ? `${named.name} is asleep.` : `${named.name} is too far off to hear you.`)
      if (hearers.length === 0 && !named) notes.push('Nobody is near enough to hear.')
      c.said = text
      c.saidAt = world.minutes
      // Every side of the conversation keeps the line, the speaker's own included; it is not copied into memories.
      const minute = world.minutes
      addTalk(c, { from: c.name, mine: true, to: to?.name ?? null, toYou: false, text, minute, fresh: false })
      for (const hearer of hearers) {
        addTalk(hearer, { from: c.name, mine: false, to: to?.name ?? null, toYou: hearer === to, text, minute, fresh: true })
      }
      const heardBy = hearers.map((hearer) => hearer.id)
      return {
        ok: true,
        done: {
          message: [`You say${to ? ` to ${to.name}` : ''}: "${text}"`, ...notes].join(' '), moodDelta: 0, minutes: 2, label: 'saying something out loud',
          event: `${c.name} said${to ? ` to ${to.name}` : ''}: "${text}"`,
          heardBy, addressed: to?.id ?? null, speech: true,
          spoken: { text, toId: to?.id ?? null, hearers: heardBy, place: placeOf(world, c) },
        },
      }
    },
  },
  {
    spec: {
      name: 'leave_note', label: 'leaving a note', tier: 'inhabitant',
      description: 'Write a short note and leave it where you are, for whoever comes by.',
      params: { text: { role: 'words', hint: `what the note says, at most ${NOTE_MAX} characters` } },
    },
    offer: () => ({ ok: true, params: {} }),
    perform(world, c, params) {
      const text = cutText(params.text ?? '', NOTE_MAX)
      if (text === '') return { ok: false, reason: 'Nothing was written: the note had no words. Put them in "text".' }
      const place = placeOf(world, c)
      world.notes.push({ id: `n${world.nextId++}`, at: { x: c.at.x, y: c.at.y }, place, by: c.name, text, minute: world.minutes })
      if (world.notes.length > NOTES_MAX) world.notes.splice(0, world.notes.length - NOTES_MAX)
      return { ok: true, done: { message: `You leave a note at ${place}.`, moodDelta: 0, minutes: 5, label: 'leaving a note', event: `${c.name} left a note at ${place}` } }
    },
  },
  {
    spec: {
      name: 'wait', label: 'staying still', tier: 'inhabitant',
      description: 'Stay where you are for a little while and do nothing in particular.',
      params: {},
    },
    offer: () => ({ ok: true, params: {} }),
    perform: (_world, c) => ({ ok: true, done: { message: 'You stay where you are for a while.', moodDelta: 0, minutes: 15, label: 'staying still', event: `${c.name} stayed still for a while` } }),
  },
]

const allows = (tier: Character['tier'], spec: MoveSpec) => spec.tier === 'inhabitant' || tier === 'origin'
const tierAllows = (c: Character, move: MoveDef) => allows(c.tier, move.spec)

/** Facility moves any facility offers, each once, in registry order. */
function facilitySpecs(tier: Character['tier']): MoveSpec[] {
  const specs: MoveSpec[] = []
  for (const f of FACILITIES) {
    for (const move of f.moves) if (allows(tier, move.spec) && !specs.some((s) => s.name === move.spec.name)) specs.push(move.spec)
  }
  return specs
}

export function manifest(tier: Character['tier']): Manifest {
  const origin = tier === 'origin'
  return {
    protocol: 'seedlings/1',
    name: 'the plot',
    description: origin
      ? 'A wide green plot of land. It was empty when you arrived: a berry bush, a hollow tree, a pond and a few trees. Anything else here, you built.'
      : 'A small town on a wide green plot: a berry bush, a hollow tree, a pond and a few trees. Pip, a seedling, built everything else here, and brought you here.',
    glossary: [
      origin ? 'a building site is a building you have started and not finished' : 'a building site is a building Pip has started and not finished',
      'a home is somewhere to sleep, with one bed for each floor, and a food place is somewhere to eat',
      'the hollow tree is where you can sleep until there is a home',
      ...FACILITIES.map((f) => `${f.name} (build it with purpose "${f.kind}"): ${f.about}`),
    ],
    stance: 'Nobody tells you what to do with your day.',
    fact: 'Only the things listed change the world. Saying or planning a thing does not do it.',
    moves: [...MOVES.filter((move) => allows(tier, move.spec)).map((move) => move.spec), ...facilitySpecs(tier)],
  }
}

const two = (n: number) => String(n).padStart(2, '0')
/** Within a tile of any tile the building covers. */
const standingAt = (c: Character, b: Building) => tilesFrom(c.at, b) <= 1
const isOpen = (f: Facility, minutes: number) => {
  if (!f.hours) return true
  const hour = clockOf(minutes).hour
  return hour >= f.hours.opens && hour < f.hours.closes
}

type Here = { facility: Facility; building: Building; move: FacilityMove }
type FacilityOffer = { ok: true; here: Here; params: Record<string, string[]> } | { ok: false; reason: string }

/** Facility moves for where this character stands: offered, refused with a reason, and what is here and nearby to see. */
function facilitiesHere(world: World, c: Character): { offers: Map<string, FacilityOffer>; lines: string[] } {
  const offers = new Map<string, FacilityOffer>()
  const lines: string[] = []
  for (const b of world.buildings) {
    const facility = facilityOf(b.facility)
    if (!facility || !inUse(b) || !standingAt(c, b)) continue
    const open = isOpen(facility, world.minutes)
    if (!open) lines.push(`${b.name} opens at ${two(facility.hours!.opens)}:00.`)
    else lines.push(...(facility.observe?.(world, b) ?? []))
    for (const move of facility.moves) {
      if (!allows(c.tier, move.spec) || offers.has(move.spec.name)) continue
      if (!open) {
        offers.set(move.spec.name, { ok: false, reason: `${b.name} is shut until ${two(facility.hours!.opens)}:00` })
        continue
      }
      const offer = move.offer({ world, c, building: b })
      offers.set(move.spec.name, typeof offer === 'string' ? { ok: false, reason: offer } : { ok: true, here: { facility, building: b, move }, params: offer })
    }
  }
  // Seen from within hearing, and so from standing there too: a facility shows it once, here or not.
  for (const { facility, building } of facilitiesNear(world, c)) lines.push(...(facility.near?.(world, building, c) ?? []))
  return { offers, lines }
}

export function observe(world: World, characterId: string): Observation {
  const c = character(world, characterId)
  const clock = clockOf(world.minutes)
  const hunger = urgency(c.body.hunger)
  const rest = urgency(c.body.tiredness)

  const available: Observation['available'] = []
  const cannot: string[] = []
  for (const move of MOVES) {
    if (!tierAllows(c, move)) continue
    const offer = move.offer(world, c)
    if (offer.ok) available.push({ name: move.spec.name, params: offer.params, ...(offer.say && { say: offer.say }) })
    else cannot.push(`${move.spec.name}: ${offer.reason}`)
  }
  const facilities = facilitiesHere(world, c)
  for (const [name, offer] of facilities.offers) {
    if (offer.ok) available.push({ name, params: offer.params })
    else cannot.push(`${name}: ${offer.reason}`)
  }

  const homeOf = c.homeId === null ? undefined : world.buildings.find((b) => b.id === c.homeId)
  const home = homeOf ? `Your home is ${homeOf.name}.` : 'You have no home.'
  // A sleeper cannot speak, so it has nobody near enough to hear it.
  const hearing = c.asleep ? [] : withinHearing(world, c)
  const people = others(world, c)
    .sort((a, b) => distance(a.at, c.at) - distance(b.at, c.at))
    .map((other) => {
      const near = hearing.includes(other) ? ', near enough to hear you' : ''
      return `${other.name}, ${away(distance(other.at, c.at))}${near}, ${other.asleep ? 'asleep' : other.doing}`
    })
  const conversation = thread(c, world.minutes).map((line) => `${talkWords(line)}${line.fresh ? ' (new)' : ''}`)
  const notes = world.notes.filter((n) => distance(n.at, c.at) <= 1).map((n) => `A note at ${n.place} from ${n.by}: "${n.text}"`)

  const around = things(world, c).map((t) => ({ text: t.describe, tiles: distance(t.at, c.at) }))
  const near = around.filter((t) => t.tiles <= 1).map((t) => t.text)
  const far = around.filter((t) => t.tiles > 1).map((t) => `${t.text}, ${away(t.tiles)}`)
  const room = `Places and things: ${far.join('; ') || 'nothing further off'}. In arm's reach: ${near.join(', ') || 'nothing'}.`

  const needs: string[] = []
  if (hunger !== 'satisfied') needs.push(`hunger ${hunger}`)
  if (rest !== 'satisfied') needs.push(`rest ${rest}`)

  return {
    self: {
      name: c.name,
      doing: c.doing,
      asleep: c.asleep,
      mood: c.body.mood,
      needs: { hunger: { level: c.body.hunger, urgency: hunger }, rest: { level: c.body.tiredness, urgency: rest } },
    },
    clock: clock.label,
    environment: `${clock.partOfDay}, ${RAIN_WORDS[world.rain]}.`,
    room,
    body: needs.join(', ') || 'comfortable',
    recentEvents: world.events.filter((e) => !e.speech && e.by !== c.id).slice(-RECENT_EVENTS).map((e) => e.text),
    available,
    cannot,
    home,
    town: c.tier === 'origin' ? townLines(world) : [],
    people,
    conversation,
    notes,
    here: facilities.lines,
  }
}

const NOTHING_LEFT = { heardBy: [], addressed: null, leaves: [], created: null, spoken: null }

/** One quiet refusal for every reason: nothing was done, so there is no mood penalty and no event. */
function refuse(message: string, label: string): ActResult {
  return { success: false, message, moodDelta: 0, minutes: 0, label, ...NOTHING_LEFT }
}

/** A note in brackets at the end, and any stop after it. */
const ANNOTATION = /\s*\([^)]*\)[\s.,;:!?]*$/

/** The checks every move goes through: awake, free, allowed here, and given choices that are on offer. Returns the refusal, or the params with names made canonical. */
function check(world: World, c: Character, spec: MoveSpec | undefined, offer: Offer | undefined, params: Record<string, string>, label: string): ActResult | { params: Record<string, string> } {
  if (c.asleep) return refuse('You are asleep.', label)
  if (world.minutes < c.busyUntil) return refuse(`You are still busy ${c.doing}.`, label)
  if (!spec || !offer) return refuse("That is not something you can do here.", label)
  if (!offer.ok) return refuse(`You cannot do that right now: ${offer.reason}.`, label)
  const resolved = { ...params }
  for (const [key, choices] of Object.entries(offer.params)) {
    if (spec.params[key]?.open) continue
    const given = params[key]
    // A setting that may be left out counts as left out when it is given blank.
    if ((given === undefined || String(given).trim() === '') && spec.params[key]?.optional) continue
    const found = given === undefined ? null : resolveName(String(given), choices)
    // A choice may be shown with a note beside it, "north of the pond (1 wide)", and copied whole.
    const bare = given === undefined || found?.ok ? null : resolveName(String(given).replace(ANNOTATION, ''), choices)
    if (bare?.ok) {
      resolved[key] = bare.name
      continue
    }
    if (found?.ok) {
      resolved[key] = found.name
      continue
    }
    return refuse(misnamed(world, key, given === undefined ? undefined : String(given), choices, found?.matches), label)
  }
  return { params: resolved }
}

function apply(world: World, c: Character, done: Done): ActResult {
  c.busyUntil = world.minutes + done.minutes
  c.doing = done.label
  c.body.mood = clamp(c.body.mood + done.moodDelta, -1, 1)
  if (done.event) addEvent(world, done.event, done.speech, c.id)
  return {
    success: true, message: done.message, moodDelta: done.moodDelta, minutes: done.minutes, label: done.label,
    heardBy: done.heardBy ?? [], addressed: done.addressed ?? null, leaves: done.leaves ?? [], created: done.created ?? null, spoken: done.spoken ?? null,
  }
}

const labelOf = (spec: MoveSpec | undefined, action: string) => spec?.label ?? `trying to ${cleanText(action, 30) || 'do something'}`

/** Carries out a world move, or refuses it in plain words. Never throws for anything a mind can send. */
export function act(world: World, characterId: string, move: Act): ActResult {
  const c = character(world, characterId)
  const action = typeof move.action === 'string' ? move.action : ''
  const params = move.params ?? {}
  const def = MOVES.find((m) => m.spec.name === action)
  const allowed = def && tierAllows(c, def) ? def : undefined
  const label = labelOf(def?.spec, action)
  const checked = check(world, c, allowed?.spec, allowed?.offer(world, c), params, label)
  if ('success' in checked) return checked
  const outcome = allowed!.perform(world, c, checked.params)
  if (!outcome.ok) return refuse(outcome.reason, outcome.label ?? label)
  return apply(world, c, outcome.done)
}

/** A facility move that did not work out: private unless it says it cost something, as a café finding nothing does. */
function failed(world: World, c: Character, outcome: { reason: string; moodDelta?: number; event?: string }, label: string): ActResult {
  const moodDelta = outcome.moodDelta ?? 0
  c.body.mood = clamp(c.body.mood + moodDelta, -1, 1)
  if (outcome.event) addEvent(world, outcome.event, false, c.id)
  return { ...refuse(outcome.reason, label), moodDelta }
}

/**
 * Carries out any move, a world move or a facility move. Facility moves may take time (the café reads
 * from the web), so this is awaited. Never throws for anything a mind can send.
 */
export async function actAny(world: World, characterId: string, move: Act, services: FacilityServices): Promise<ActResult> {
  const action = typeof move.action === 'string' ? move.action : ''
  if (MOVES.some((m) => m.spec.name === action)) return act(world, characterId, move)

  const c = character(world, characterId)
  const params = move.params ?? {}
  const offer = facilitiesHere(world, c).offers.get(action)
  const spec = offer?.ok ? offer.here.move.spec : FACILITIES.flatMap((f) => f.moves).find((m) => m.spec.name === action)?.spec
  const label = labelOf(spec, action)
  const checked = check(world, c, offer ? spec : undefined, offer?.ok ? { ok: true, params: offer.params } : offer, params, label)
  if ('success' in checked) return checked
  const { facility, building, move: facilityMove } = (offer as Extract<FacilityOffer, { ok: true }>).here
  let outcome
  try {
    outcome = await facilityMove.perform({ world, c, building, services }, checked.params)
  } catch (error) {
    console.error(`[seedlings] ${facility.kind} failed at ${action}:`, error instanceof Error ? error.message : error)
    return refuse('Something went wrong there. It might work later.', label)
  }
  if (!outcome.ok) return failed(world, c, outcome, label)
  return apply(world, c, { ...outcome, leaves: outcome.leaves ?? [] })
}
