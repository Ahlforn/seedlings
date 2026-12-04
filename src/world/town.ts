/** THE TOWN: how the town stands, in the facts Pip sees on every turn. */

import type { Building, Character, World } from '../shared/types.ts'
import { andList } from '../shared/names.ts'
import { inBed, numberWord } from './beds.ts'
import { clockOf } from './clock.ts'
import { homeless, homesWithRoom, residents } from './people.ts'
import { candidateSites, siteWords } from './sites.ts'

/** How the one line begins that is a feeling rather than a fact. */
export const SITS_BADLY = 'It sits badly with you'

const nameOf = (c: Character) => c.tier === 'origin' ? 'you' : c.name
const orNone = (names: string[]) => names.join(', ') || 'none'

/** "Snug, 3 beds, 1 free, taken by Mo and Fen". A closed or broken home says so, and has no bed to give. */
function homeWords(world: World, b: Building): string {
  const living = residents(world, b).map(nameOf)
  const beds = b.recipe.floors
  const shut = b.closed ? 'closed' : b.repairLeft > 0 ? 'broken' : ''
  const free = shut ? 0 : beds - living.length
  return [
    b.name, shut, `${beds} ${beds === 1 ? 'bed' : 'beds'}`,
    free > 0 ? `${free} free` : '', living.length ? `taken by ${andList(living)}` : '',
  ].filter(Boolean).join(', ')
}

/** Whoever woke in the open this calendar day, or the day before while that night is still the last one. Who is out there now has yet to wake. */
function sleptOut(world: World): Character[] {
  const { day, hour } = clockOf(world.minutes)
  return world.characters.filter((c) => (c.outDay === day || (hour < 6 && c.outDay === day - 1)) && !(c.asleep && !inBed(world, c)))
}

export function townLines(world: World): string[] {
  const without = world.characters.filter((c) => c.homeId === null)
  const others = homeless(world)
  const out = sleptOut(world)
  const finished = world.buildings.filter((b) => b.workLeft === 0)
  const homes = finished.filter((b) => b.purpose === 'home')
  const lines: string[] = []
  if (without.length) lines.push(`No home: ${without.map(nameOf).join(', ')}`)
  lines.push(`Homes: ${homes.map((b) => homeWords(world, b)).join('; ') || 'none'}`)
  if (without.length && homesWithRoom(world).length === 0) lines.push('No home has a free bed, so nobody can be given one or brought to life.')
  if (out.length) lines.push(`Slept in the open last night: ${out.map(nameOf).join(', ')}`)
  const names = (buildings: Building[]) => orNone(buildings.map((b) => b.name))
  lines.push(`Unfinished: ${names(world.buildings.filter((b) => b.workLeft > 0))}. Broken: ${names(finished.filter((b) => b.repairLeft > 0))}.`)
  lines.push(`Room to build: ${orNone(candidateSites(world).map(siteWords))}`)
  if (others.length) lines.push(`${SITS_BADLY} that ${numberWord(others.length)} ${others.length === 1 ? 'other has' : 'others have'} no home.`)
  return lines
}
