import { boardAt, characterAt, originFor } from '../../web/draw.ts'
import { tileToScreen } from '../../src/shared/iso.ts'
import type { StateView } from '../../src/shared/types.ts'

const person = (id: string, name: string, x: number, y: number, tier: 'origin' | 'inhabitant') => ({
  id, name, tier, look: tier === 'origin' ? null : { colour: 'blue' as const, mark: 'ears' as const }, home: '', at: { x, y },
  asleep: false, doing: 'idle', said: '', mood: 0, thought: '', onMind: [] })
const state: StateView = {
  clock: '06:00, day 1', day: 1, night: false, weather: 'dry', size: 24, features: [], buildings: [], boards: [], notes: [], events: [], gallery: [], owner: { sites: [], buildings: [], facilities: [], weathers: [] }, cafe: { today: 0, total: 0, missing: 0, failed: 0, recentMisses: [], recentFinds: [] },
  population: { count: 1, limit: 1 }, budget: { leftToday: 1, canThink: true, reason: 'thinking', trouble: '' },
  characters: [person('pip', 'Pip', 12, 12, 'origin'), person('c4', 'Mo', 14, 12, 'inhabitant')],
}

test('clicking on an inhabitant picks it, Pip picks Pip, and empty grass picks nobody', () => {
  const origin = originFor(state, 800, 600)
  const mo = tileToScreen({ x: 14.5, y: 12.5 }, origin)
  const pip = tileToScreen({ x: 12.5, y: 12.5 }, origin)
  expect(characterAt(state, { x: mo.x, y: mo.y - 10 }, 800, 600)).toBe('c4')
  expect(characterAt(state, { x: pip.x, y: pip.y - 15 }, 800, 600)).toBe('pip')
  expect(characterAt(state, { x: mo.x + 300, y: mo.y }, 800, 600)).toBeNull()
})

test('clicking a board picks it, a character in front wins, and grass picks nothing', () => {
  const board: StateView['buildings'][number] = {
    id: 'b9', name: 'Board', purpose: 'other', about: '', at: { x: 5, y: 5 }, workLeft: 0, workTotal: 1, startedDay: 1, facility: 'board', builtBy: 'nobody', closed: false, repairLeft: 0,
    recipe: { footprint: 1, floors: 1, wall: 'cream', roof: 'flat', roofColour: 'red', door: false, windows: 0, sign: '', extras: [] } }
  const withBoard: StateView = { ...state, buildings: [board], boards: [{ id: 'b9', name: 'Board', notices: [] }], characters: [person('pip', 'Pip', 12, 12, 'origin'), person('c4', 'Mo', 5, 5, 'inhabitant')] }
  const origin = originFor(withBoard, 800, 600)
  const centre = tileToScreen({ x: 5.5, y: 5.5 }, origin)
  const near = { x: centre.x, y: centre.y - 14 }
  // Mo stands in front of the board, so a click on Mo is Mo's.
  const alone: StateView = { ...withBoard, characters: [withBoard.characters[0]] }
  expect(boardAt(alone, near, 800, 600)).toBe('b9')
  const mo = tileToScreen({ x: 6.5, y: 5.5 }, origin)
  expect(characterAt(withBoard, { x: mo.x, y: mo.y - 10 }, 800, 600)).toBe('c4')
  expect(boardAt(alone, { x: mo.x, y: mo.y - 10 }, 800, 600)).toBe('b9')
  expect(boardAt(withBoard, { x: mo.x, y: mo.y - 10 }, 800, 600)).toBeNull()
  expect(boardAt(alone, { x: centre.x + 300, y: centre.y }, 800, 600)).toBeNull()
})
