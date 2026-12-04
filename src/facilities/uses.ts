/** Daily use counters for facility limits. Kept apart from the contract so that a facility can count without importing the registry. */

import type { World } from '../shared/types.ts'
import { inWorldDay } from '../world/clock.ts'

export function usesToday(world: World, key: string): number {
  const use = world.uses[key]
  return use && use.day === inWorldDay(world.minutes) ? use.count : 0
}

export function countUse(world: World, key: string): void {
  world.uses[key] = { day: inWorldDay(world.minutes), count: usesToday(world, key) + 1 }
}
