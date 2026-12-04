import { createWorld, advance, urgency, addEvent, character, PIP_ID } from '../../src/world/world.ts'

test('the plot starts with only natural features and Pip', () => {
  const w = createWorld(1)
  expect(w.buildings).toEqual([])
  expect(w.features.map(f => f.kind).sort()).toEqual(
    ['berry_bush', 'hollow_tree', 'pond', 'tree', 'tree', 'tree', 'tree', 'tree', 'tree'])
  expect(w.characters).toHaveLength(1)
  expect(character(w, PIP_ID)).toMatchObject({ name: 'Pip', tier: 'origin', asleep: false })
})
test('the same seed gives the same world', () => {
  expect(createWorld(7)).toEqual(createWorld(7))
  expect(createWorld(7).features).not.toEqual(createWorld(8).features)
})
test('no two features share a tile', () => {
  const tiles = createWorld(3).features.map(f => `${f.at.x},${f.at.y}`)
  expect(new Set(tiles).size).toBe(tiles.length)
})
test('an hour awake makes Pip hungrier and more tired', () => {
  const w = createWorld(1); advance(w, 60)
  expect(character(w, PIP_ID).body.hunger).toBeCloseTo(0.26, 5)
  expect(character(w, PIP_ID).body.tiredness).toBeCloseTo(0.15, 5)
})
test('a sleeper rests and wakes on its own', () => {
  const w = createWorld(1); const p = character(w, PIP_ID)
  p.asleep = true; p.body.tiredness = 0.5
  advance(w, 240)
  expect(p.asleep).toBe(false)
  expect(w.events.at(-1)!.text).toBe('Pip woke up')
})
test('body values stay in range over a long time', () => {
  const w = createWorld(1); advance(w, 1440 * 5)
  const b = character(w, PIP_ID).body
  expect(b.hunger).toBeLessThanOrEqual(1); expect(b.tiredness).toBeLessThanOrEqual(1)
})
test('urgency words', () => {
  expect([0.1, 0.4, 0.7, 0.9].map(urgency)).toEqual(['satisfied', 'mild', 'strong', 'urgent'])
})
test('only the newest 50 events are kept', () => {
  const w = createWorld(1); for (let i = 0; i < 60; i++) addEvent(w, `e${i}`)
  expect(w.events).toHaveLength(50); expect(w.events.at(-1)!.text).toBe('e59')
})

// ---- Stage 2 ----
import { migrateWorld } from '../../src/world/world.ts'
import { observe } from '../../src/world/seam.ts'
test('nobody in a new world has slept anywhere yet', () => {
  const w = createWorld(1)
  expect(w.wokeOut).toEqual([])
  expect(character(w, PIP_ID)).toMatchObject({ sleepsAt: null, wetSleep: false, stormSleep: false, nightsOut: 0, outDay: -1, mindedDay: -1 })
})
test('a new world starts with no notes and room for nobody', () => {
  const w = createWorld(1)
  expect(w.notes).toEqual([]); expect(w.populationLimit).toBe(0)
  expect(character(w, PIP_ID)).toMatchObject({ homeId: null, look: null, sheet: null, talk: [] })
})
// Review Focus 3
test('a stage 1 world gains the new fields and keeps everything else', () => {
  const old = JSON.parse(JSON.stringify(createWorld(1)))
  delete old.notes; delete old.populationLimit
  for (const c of old.characters) { delete c.homeId; delete c.look; delete c.sheet; delete c.talk }
  old.minutes = 5000
  const w = migrateWorld(old)
  expect(w.minutes).toBe(5000); expect(w.notes).toEqual([]); expect(w.populationLimit).toBe(0)
  expect(w.characters[0]).toMatchObject({ id: 'pip', homeId: null, look: null, sheet: null, talk: [] })
})

// Review Focus 2
test('a stage 3 world with something heard shows it once more as new', () => {
  const w = createWorld(1); const c = character(w, PIP_ID) as any
  delete c.talk; c.heard = [{ from: 'Mo', text: 'Hi', minute: w.minutes, toYou: true }]
  migrateWorld(w)
  expect(observe(w, PIP_ID).conversation).toEqual(['Mo said to you: "Hi" (new)']); expect('heard' in character(w, PIP_ID)).toBe(false)
})
test('a stage 3 line older than two hours is still seen once as new', () => {
  const w = createWorld(1); w.minutes += 500; const c = character(w, PIP_ID) as any
  delete c.talk; c.heard = [{ from: 'Mo', text: 'Hi', minute: w.minutes - 200, toYou: false }]
  migrateWorld(w)
  expect(observe(w, PIP_ID).conversation).toEqual(['Mo said: "Hi" (new)'])
})
test('speech events are marked, and old ones are not', () => {
  const w = createWorld(1); addEvent(w, 'x'); addEvent(w, 'y', true)
  expect(w.events.map((e) => e.speech)).toEqual([undefined, true])
})

// Review Focus 3 (stage 3)
test('a stage 2 world gains the stage 3 fields', () => {
  const old = JSON.parse(JSON.stringify(createWorld(1))); delete old.weatherHeldUntil; delete old.pictures; delete old.uses
  old.buildings.push({ id: 'b1', name: 'Burrow', purpose: 'home', about: '', at: { x: 2, y: 2 }, workLeft: 0, workTotal: 3, startedDay: 1,
    recipe: { footprint: 1, floors: 1, wall: 'cream', roof: 'flat', roofColour: 'red', door: true, windows: 0, sign: '', extras: [] } })
  const w = migrateWorld(old)
  expect(w).toMatchObject({ weatherHeldUntil: 0, pictures: [], uses: {} })
  expect(w.buildings[0]).toMatchObject({ facility: null, builtBy: 'origin', closed: false, repairLeft: 0 })
})

test('over time it is mostly dry, and the weather moves one step at a time', () => {
  const w = createWorld(1); const hours = [0, 0, 0, 0]; let before = w.rain
  for (let i = 0; i < 40_000; i++) { advance(w, 60); hours[w.rain]++; expect(Math.abs(w.rain - before)).toBeLessThanOrEqual(1); before = w.rain }
  const part = hours.map((h) => h / 40_000)
  ;[0.6, 0.25, 0.1, 0.05].forEach((want, i) => expect(Math.abs(part[i] - want)).toBeLessThan(0.04))
}, 60_000)

// ---- Stage 4 ----
test('stage 3 refusal events are dropped on load, and what really happened stays', () => {
  const w = createWorld(1)
  addEvent(w, 'Old Wren tried saying something out loud and it did not work')
  addEvent(w, 'Mo looked for moths and found nothing', false, 'c2')
  addEvent(w, 'Pip went to sleep')
  addEvent(w, 'Pip tried starting a building and it did not work')
  addEvent(w, 'Mo said: "I tried the stew and it did not work for me, but thanks."', true)
  migrateWorld(w)
  expect(w.events.map((e) => e.text)).toEqual(['Mo looked for moths and found nothing', 'Pip went to sleep', 'Mo said: "I tried the stew and it did not work for me, but thanks."'])
})
