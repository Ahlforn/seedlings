/**
 * What a facility is. A facility is a module that adds a place with moves of its own. The world offers those
 * moves only to someone standing at a finished, open, unbroken building of that kind, within its hours.
 */

import type { Building, Character, Recipe, Tile, World } from '../shared/types.ts'
import type { Store } from '../store/store.ts'
import { HEARING, inUse } from '../world/people.ts'
import type { Left, MoveSpec } from '../world/seam.ts'
import { FACILITIES, facilityOf } from './index.ts'

export { countUse, usesToday } from './uses.ts'

/** What the town lends a facility. It never gets the model. */
export type FacilityServices = {
  store: Store
  /** GET a URL and parse JSON; rejects on network errors, timeouts and non-2xx answers */
  fetchJson(url: string): Promise<unknown>
  now(): number
}

export type FacilityContext = { world: World; c: Character; building: Building; services: FacilityServices }

export type FacilityOutcome =
  /** event is left out for what the town does not see, such as reading */
  | { ok: true; message: string; minutes: number; moodDelta: number; label: string; event?: string; leaves?: Left[] }
  /** A failure is private unless it says otherwise: moodDelta and event are for a try that cost something. */
  | { ok: false; reason: string; moodDelta?: number; event?: string }

export type FacilityMove = {
  /** spec.tier is the smallest tier allowed */
  spec: MoveSpec
  /** Choices that are true right now, or a reason the move is refused. Pure: reads the world only. */
  offer(ctx: Omit<FacilityContext, 'services'>): Record<string, string[]> | string
  perform(ctx: FacilityContext, params: Record<string, string>): FacilityOutcome | Promise<FacilityOutcome>
}

export type Facility = {
  /** the word used as a building's purpose, e.g. 'cafe' */
  kind: string
  /** e.g. 'an internet café' */
  name: string
  /** one plain line: what it is for */
  about: string
  /** how it looks when the owner places one */
  look: Recipe
  /** in-world hours, closes exclusive; null when always open */
  hours: { opens: number; closes: number } | null
  moves: FacilityMove[]
  /** extra lines a character standing here observes */
  observe?(world: World, building: Building): string[]
  /** what a character within hearing sees of it from where it stands, at it or nearby */
  near?(world: World, building: Building, c: Character): string[]
  /** a character within hearing has taken in what it showed them */
  noticed?(world: World, building: Building, c: Character): void
  /** called each step of the town, whether or not any building of this kind stands */
  tidy?(world: World, services: FacilityServices): void
}

/** Tiles from a point to the nearest tile the building covers. */
export function tilesFrom(at: Tile, b: Building): number {
  const last = b.recipe.footprint - 1
  return Math.abs(at.x - Math.max(b.at.x, Math.min(at.x, b.at.x + last))) + Math.abs(at.y - Math.max(b.at.y, Math.min(at.y, b.at.y + last)))
}

/** Facility buildings in use within hearing of c: what it can see from where it stands. */
export function facilitiesNear(world: World, c: Character): { facility: Facility; building: Building }[] {
  const near: { facility: Facility; building: Building }[] = []
  for (const building of world.buildings) {
    const facility = facilityOf(building.facility)
    if (facility && inUse(building) && tilesFrom(c.at, building) <= HEARING) near.push({ facility, building })
  }
  return near
}

/** c has taken in what every facility near enough showed it. Called once a turn has seen it. */
export function noticedBy(world: World, c: Character): void {
  for (const { facility, building } of facilitiesNear(world, c)) facility.noticed?.(world, building, c)
}

/** Each facility kind tidies what it keeps in the world. */
export function tidyFacilities(world: World, services: FacilityServices): void {
  for (const facility of FACILITIES) facility.tidy?.(world, services)
}
