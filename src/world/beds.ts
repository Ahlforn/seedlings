/** Who may sleep where: beds, the hollow tree and the open. */

import type { Building, Character, Tile, World } from '../shared/types.ts'
import { distance, inUse, residents } from './people.ts'

/** Where a sleeper is who has no bed: kept as their place, in the world. */
export const OPEN = 'open'
export const OPEN_GROUND = 'the open ground'

const isHome = (b: Building) => b.purpose === 'home' && inUse(b)

/** A bed is a floor with no resident, in or out, and no guest asleep in it. Nobody is their own guest. */
function freeBeds(world: World, b: Building, c: Character): number {
  const guests = world.characters.filter((other) => other !== c && other.asleep && other.sleepsAt === b.id && other.homeId !== b.id)
  return b.recipe.floors - residents(world, b).length - guests.length
}

/** Whether this character may have a bed at a place now: their own, or a free one. */
export function bedAt(world: World, c: Character, placeId: string): boolean {
  const b = world.buildings.find((home) => home.id === placeId)
  if (b) return isHome(b) && (c.homeId === b.id || freeBeds(world, b, c) > 0)
  const tree = world.features.find((f) => f.id === placeId && f.kind === 'hollow_tree')
  return tree !== undefined && !world.characters.some((other) => other !== c && other.asleep && other.sleepsAt === placeId)
}

/** The places this character may have a bed, nearest first. */
export function bedsFor(world: World, c: Character): { name: string; at: Tile; id: string }[] {
  return [...world.features, ...world.buildings]
    .filter((place) => bedAt(world, c, place.id))
    .map(({ name, at, id }) => ({ name, at, id }))
    .sort((a, b) => distance(a.at, c.at) - distance(b.at, c.at))
}

/**
 * Whether a sleeper is in a bed where they sleep right now. A guest keeps the bed they fell asleep in, whoever it is
 * given to meanwhile, so only the place itself counts. A sleeper from stage 3 has no place, and is in a bed.
 */
export function inBed(world: World, c: Character): boolean {
  if (c.sleepsAt === null) return true
  return world.buildings.some((b) => b.id === c.sleepsAt && isHome(b)) ||
    world.features.some((f) => f.id === c.sleepsAt && f.kind === 'hollow_tree')
}

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
/** Words up to twelve, digits beyond. */
export const numberWord = (n: number) => NUMBERS[n] ?? String(n)

/** What someone remembers of sleeping out: how many nights in a row, and how the last of them was. */
export function sleptOutText(nights: number, wet: boolean, storm: boolean): string {
  const rain = storm ? 'in a storm' : wet ? 'in hard rain' : ''
  if (nights === 1) return `I slept in the open${rain && `, ${rain}`}.`
  return `I have slept in the open ${numberWord(nights)} nights now${rain && `, the last ${rain}`}.`
}
